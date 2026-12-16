// Packet orchestration.
// Formulas run only after the packet and the explicit selection validate.
// No Forge SDK, network, storage, or clock is used. asOf is caller-supplied.

import { createHash } from 'node:crypto';

import { validatePacket } from '../domain/validatePacket.js';
import { compareQuantities } from './compare.js';
import { ambiguityCodes, ambiguityLimitation, resolveMeasurementList } from './measurementSelection.js';
import { evaluateVesselMechanics } from './mechanical.js';
import { evaluateOxygenEvidence } from './oxygen.js';
import { evaluateBatchVariability, evaluateRunPerformance } from './performance.js';
import { evaluateScenarioQuality } from './quality.js';
import { fingerprintResult, inspectFormula } from './registry.js';
import { evaluateThermalEvidence } from './thermal.js';

export const ENGINE_VERSION = '2.0.0';
export const NON_AUTHORITY_STATEMENT = 'synthetic_demo records have no process authority. This evaluation does not approve manufacture, a scale-up, or a cooling margin.';

const FORMULA_ORDER = [
  'specific_power_input',
  'impeller_tip_speed',
  'volumetric_mass_transfer_coefficient',
  'oxygen_transfer_rate',
  'oxygen_uptake_rate',
  'dissolved_oxygen_balance',
  'volumetric_productivity',
  'fermentation_yield',
  'batch_variability',
  'heat_removal_comparison'
];

function canonicalize(value) {
  if (Array.isArray(value)) {
    const items = value.map(canonicalize);
    if (items.every((item) => item && typeof item === 'object' && !Array.isArray(item) && typeof item.id === 'string')) {
      items.sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
    }
    return items;
  }
  if (value && typeof value === 'object') {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = canonicalize(value[key]);
    }
    return sorted;
  }
  return value;
}

export function fingerprintPacket(payload) {
  return createHash('sha256').update(JSON.stringify(canonicalize(payload))).digest('hex');
}

function diagnostic(path, code, message, severity = 'error') {
  return { path, code, message, severity };
}

function blockedResult(formulaId, contextId, status, codes, limitations, fingerprint) {
  return {
    schemaVersion: '2.0.0',
    resultId: `s2-7-${formulaId}-${contextId}`,
    formulaId,
    formulaVersion: '2.0.0',
    contextId,
    status,
    value: null,
    canonicalUnit: null,
    inputs: { original: [], normalized: [] },
    sourceRefs: [],
    assumptions: [],
    limitations,
    uncertainty: null,
    diagnosticCodes: codes,
    inputFingerprint: fingerprint,
    dataClass: 'synthetic_demo'
  };
}

function withUpstream(result, upstreamResults) {
  const diagnosticCodes = [...result.diagnosticCodes];
  for (const upstream of upstreamResults) {
    diagnosticCodes.push(`UPSTREAM:${upstream.resultId}:${upstream.status}`);
    for (const code of upstream.diagnosticCodes) {
      diagnosticCodes.push(`UPSTREAM_CODE:${code}`);
    }
  }
  return {
    ...result,
    diagnosticCodes: [...new Set(diagnosticCodes)]
  };
}

function findById(items, id) {
  return (items || []).find((item) => item && item.id === id) || null;
}

function normalizeSelection(selection) {
  const source = selection && typeof selection === 'object' ? selection : {};
  return {
    campaignId: typeof source.campaignId === 'string' ? source.campaignId : null,
    sourceVesselId: typeof source.sourceVesselId === 'string' ? source.sourceVesselId : null,
    targetVesselId: typeof source.targetVesselId === 'string' ? source.targetVesselId : null,
    runIds: Array.isArray(source.runIds) ? [...source.runIds].sort() : null,
    cohortRunIds: Array.isArray(source.cohortRunIds) ? [...source.cohortRunIds].sort() : null,
    manufacturingSliceId: typeof source.manufacturingSliceId === 'string' ? source.manufacturingSliceId : null,
    evaluationSelections: source.evaluationSelections && typeof source.evaluationSelections === 'object'
      ? source.evaluationSelections
      : {}
  };
}

function selectionDiagnostics(packet, selection) {
  const diagnostics = [];
  if (!selection.campaignId || !selection.sourceVesselId || !selection.targetVesselId || !Array.isArray(selection.runIds)) {
    diagnostics.push(diagnostic('$.selection', 'INVALID_SELECTION', 'Selection needs campaignId, sourceVesselId, targetVesselId, and runIds.'));
    return diagnostics;
  }
  if (packet.campaign && selection.campaignId !== packet.campaign.id) {
    diagnostics.push(diagnostic('$.selection.campaignId', 'CROSS_CAMPAIGN_REF', `Selection campaign ${selection.campaignId} does not match packet campaign ${packet.campaign.id}.`));
  }
  if (!findById(packet.vessels, selection.sourceVesselId)) {
    diagnostics.push(diagnostic('$.selection.sourceVesselId', 'BROKEN_REF', 'Source vessel is not in the packet.'));
  }
  if (!findById(packet.vessels, selection.targetVesselId)) {
    diagnostics.push(diagnostic('$.selection.targetVesselId', 'BROKEN_REF', 'Target vessel is not in the packet.'));
  }
  for (const runId of selection.runIds) {
    const run = findById(packet.runs, runId);
    if (!run) {
      diagnostics.push(diagnostic(`$.selection.runIds.${runId}`, 'BROKEN_REF', `Run ${runId} is not in the packet.`));
    } else if (run.campaignId && packet.campaign && run.campaignId !== packet.campaign.id) {
      diagnostics.push(diagnostic(`$.selection.runIds.${runId}`, 'CROSS_CAMPAIGN_REF', `Run ${runId} belongs to another campaign.`));
    }
  }
  for (const runId of selection.cohortRunIds || []) {
    if (!findById(packet.runs, runId)) {
      diagnostics.push(diagnostic(`$.selection.cohortRunIds.${runId}`, 'BROKEN_REF', `Cohort run ${runId} is not in the packet.`));
    }
  }
  if (selection.manufacturingSliceId) {
    const slices = packet.manufacturingTarget && packet.manufacturingTarget.scenarios;
    if (!Array.isArray(slices) || !slices.some((item) => item.scenarioId === selection.manufacturingSliceId)) {
      diagnostics.push(diagnostic('$.selection.manufacturingSliceId', 'BROKEN_REF', 'Manufacturing slice is not in the packet.'));
    }
  }
  return diagnostics;
}

function chooseMeasurement(record, kind, selection) {
  return resolveMeasurementList(
    record && record.measurements,
    kind,
    record && record.id,
    selection.evaluationSelections
  );
}

function recordedAnalyticalMethod(run, measurement) {
  if (run && typeof run.analyticalMethod === 'string' && run.analyticalMethod.length > 0) {
    return run.analyticalMethod;
  }
  if (measurement && typeof measurement.analyticalMethod === 'string' && measurement.analyticalMethod.length > 0) {
    return measurement.analyticalMethod;
  }
  const quantity = measurement && measurement.quantity;
  if (quantity && typeof quantity.analyticalMethod === 'string' && quantity.analyticalMethod.length > 0) {
    return quantity.analyticalMethod;
  }
  return null;
}

function recordedOperatingMode(run) {
  if (run && typeof run.runRole === 'string' && run.runRole.length > 0) {
    return run.runRole;
  }
  return null;
}

function nameplateQuotientView(designBasis) {
  const quotient = designBasis && designBasis.nominalNameplateQuotient;
  if (!quotient || typeof quotient !== 'object' || Array.isArray(quotient)) {
    return null;
  }
  if (typeof quotient.value !== 'number' || !Number.isFinite(quotient.value)) {
    return null;
  }
  if (typeof quotient.unit !== 'string' || quotient.unit.length === 0) {
    return null;
  }
  if (typeof quotient.basis !== 'string' || quotient.basis.length === 0) {
    return null;
  }
  return {
    value: quotient.value,
    unit: quotient.unit,
    basis: quotient.basis,
    role: 'label_ratio',
    isWorkingVolumeComparison: false,
    isCriterion: false
  };
}

function absentComparison(status, codes, assumption) {
  return {
    status,
    delta: null,
    ratio: null,
    relativeChangePct: null,
    ratioStatus: 'not_applicable',
    ratioReason: null,
    canonicalUnit: null,
    dimension: null,
    diagnosticCodes: codes,
    source: null,
    target: null,
    assumptions: assumption ? [assumption] : []
  };
}

function emptyComparisons() {
  const row = absentComparison('missing_inputs', [], null);
  return {
    nameplateQuotient: {
      value: null,
      unit: null,
      basis: null,
      role: 'label_ratio',
      isWorkingVolumeComparison: false,
      isCriterion: false
    },
    workingVolume: { ...row },
    nominalVolume: { ...row },
    impellerPower: { ...row },
    specificPower: { ...row },
    tipSpeed: { ...row }
  };
}

function stampResult(result) {
  return {
    ...result,
    inputFingerprint: fingerprintResult({
      formulaId: result.formulaId,
      formulaVersion: result.formulaVersion,
      contextId: result.contextId,
      normalizedInputs: result.inputs && Array.isArray(result.inputs.normalized) ? result.inputs.normalized : [],
      sourceRefs: Array.isArray(result.sourceRefs) ? result.sourceRefs : []
    })
  };
}

function quantitySnapshot(measurement) {
  if (!measurement) {
    return null;
  }
  return {
    id: measurement.id,
    quantityKind: measurement.quantityKind,
    value: measurement.quantity ? measurement.quantity.value : null,
    unit: measurement.quantity ? measurement.quantity.unit : null,
    basis: measurement.quantity ? measurement.quantity.basis : null,
    sourceRef: measurement.quantity ? measurement.quantity.sourceRef : null
  };
}

function selectedPayload(packet, selection, asOf) {
  const vessels = [selection.sourceVesselId, selection.targetVesselId].map((id) => findById(packet.vessels, id)).filter(Boolean);
  return {
    engineVersion: ENGINE_VERSION,
    formulaVersion: '2.0.0',
    formulaOrder: FORMULA_ORDER,
    asOf: asOf === undefined ? null : asOf,
    selection,
    vessels: vessels.map((vessel) => ({
      id: vessel.id,
      measurements: (vessel.measurements || []).map(quantitySnapshot)
    })),
    runs: (selection.runIds || []).map((id) => {
      const run = findById(packet.runs, id);
      return run ? {
        id: run.id,
        startedAt: run.startedAt,
        endedAt: run.endedAt,
        feedstockLotId: run.feedstockLotId,
        measurements: (run.measurements || []).map(quantitySnapshot)
      } : { id };
    }),
    manufacturingSliceId: selection.manufacturingSliceId
  };
}

function reportedFrom(record, contextId) {
  return (record && record.measurements ? record.measurements : []).map((measurement) => ({
    contextId,
    field: measurement.quantityKind,
    value: measurement.quantity && typeof measurement.quantity.value === 'number' ? measurement.quantity.value : null,
    unit: measurement.quantity ? measurement.quantity.unit : null,
    basis: measurement.quantity ? measurement.quantity.basis : null,
    sourceRef: measurement.quantity ? measurement.quantity.sourceRef : null,
    role: 'reported_evidence'
  }));
}

function descriptor(result, quantityKind) {
  if (!result || (result.status !== 'calculated' && result.status !== 'calculated_with_assumptions')) {
    return null;
  }
  return {
    value: result.value,
    unit: result.canonicalUnit,
    quantityKind,
    basis: 'calculated_descriptor',
    sourceRef: result.resultId
  };
}

function measurementQuantity(measurement) {
  if (!measurement || !measurement.quantity) {
    return null;
  }
  return { ...measurement.quantity, quantityKind: measurement.quantityKind };
}

function emptyReport(contextId, diagnostics, fingerprint) {
  return {
    schemaVersion: '2.0.0',
    dataClass: 'synthetic_demo',
    contextId,
    engineVersion: ENGINE_VERSION,
    inputFingerprint: fingerprint,
    nonAuthorityStatement: NON_AUTHORITY_STATEMENT,
    humanReviewDisposition: 'pending_human_review',
    results: [],
    reportedEvidence: [],
    comparisons: emptyComparisons(),
    evidenceCoverage: [],
    engineeringCompatibility: { axis: 'engineering_compatibility', status: 'undetermined' },
    diagnostics
  };
}

/**
 * Evaluate one explicit selection.
 * `request.packet` is not modified. `request.asOf` is not invented.
 */
export function evaluatePacket(request = {}) {
  const packet = request.packet && typeof request.packet === 'object' ? request.packet : {};
  const selection = normalizeSelection(request.selection);
  const asOf = Object.prototype.hasOwnProperty.call(request, 'asOf') ? request.asOf : null;
  const fingerprint = fingerprintPacket(selectedPayload(packet, selection, asOf));
  const contextId = selection.campaignId || 'unscoped';
  const packetReport = validatePacket(packet);
  const selectionReport = packetReport.ok ? selectionDiagnostics(packet, selection) : [];
  const diagnostics = [...packetReport.diagnostics, ...selectionReport];
  if (!packetReport.ok || selectionReport.length > 0) {
    return emptyReport(contextId, diagnostics, fingerprint);
  }
  const nameplate = nameplateQuotientView(packet.designBasis);
  if (!nameplate) {
    diagnostics.push(diagnostic(
      '$.designBasis.nominalNameplateQuotient',
      'INVALID_NAMEPLATE_QUOTIENT',
      'nominalNameplateQuotient needs a finite value, unit, and basis. Formulas were not run.'
    ));
    return emptyReport(contextId, diagnostics, fingerprint);
  }

  const source = findById(packet.vessels, selection.sourceVesselId);
  const target = findById(packet.vessels, selection.targetVesselId);
  const results = [];
  const powerInputs = ['impeller_power', 'working_volume'];
  const tipInputs = ['rotational_speed', 'impeller_diameter'];
  const sourceMechanics = evaluateVesselMechanics(source);
  const targetMechanics = evaluateVesselMechanics(target);
  const ambiguousHits = (record, kinds) => kinds
    .map((kind) => ({ kind, ...chooseMeasurement(record, kind, selection) }))
    .filter((hit) => hit.ambiguous);

  function pushAmbiguous(formulaId, recordId, hits) {
    const candidateIds = hits.flatMap((hit) => hit.candidateIds);
    for (const hit of hits) {
      diagnostics.push(diagnostic(
        `$.vessels.${recordId}.${hit.kind}`,
        'AMBIGUOUS_SELECTION',
        ambiguityLimitation(hit.kind, hit.candidateIds),
        'error'
      ));
    }
    results.push(blockedResult(
      formulaId,
      recordId,
      'invalid_inputs',
      ambiguityCodes(candidateIds),
      hits.map((hit) => ambiguityLimitation(hit.kind, hit.candidateIds)),
      fingerprint
    ));
  }

  for (const [vessel, mechanics] of [[source, sourceMechanics], [target, targetMechanics]]) {
    const powerHits = ambiguousHits(vessel, powerInputs);
    const tipHits = ambiguousHits(vessel, tipInputs);
    if (powerHits.length > 0) {
      pushAmbiguous('specific_power_input', vessel.id, powerHits);
    } else {
      results.push(mechanics.specificPower);
    }
    if (tipHits.length > 0) {
      pushAmbiguous('impeller_tip_speed', vessel.id, tipHits);
    } else {
      results.push(mechanics.tipSpeed);
    }
    const kla = chooseMeasurement(vessel, 'volumetric_mass_transfer_coefficient', selection);
    if (kla.ambiguous) {
      pushAmbiguous('volumetric_mass_transfer_coefficient', vessel.id, [{ kind: 'volumetric_mass_transfer_coefficient', candidateIds: kla.candidateIds }]);
    } else {
      results.push(inspectFormula('volumetric_mass_transfer_coefficient', {
        volumetric_mass_transfer_coefficient: measurementQuantity(kla.measurement)
      }, vessel.id));
    }
  }

  const slice = selection.manufacturingSliceId
    ? packet.manufacturingTarget.scenarios.find((item) => item.scenarioId === selection.manufacturingSliceId)
    : null;
  const oxygenContexts = [
    [source.id, source.measurements],
    [slice ? slice.id : target.id, slice ? slice.measurements : []]
  ];
  for (const [oxygenContext, measurements] of oxygenContexts) {
    const oxygen = evaluateOxygenEvidence(measurements, oxygenContext, selection.evaluationSelections);
    for (const result of [oxygen.oxygenTransferRate, oxygen.oxygenUptakeRate, oxygen.dissolvedOxygenBalance]) {
      if (result.diagnosticCodes.includes('AMBIGUOUS_SELECTION')) {
        diagnostics.push(diagnostic(
          `$.results.${result.resultId}`,
          'AMBIGUOUS_SELECTION',
          result.assumptions.find((line) => line.startsWith('AMBIGUOUS_SELECTION')) || 'An oxygen input has more than one measurement.',
          'error'
        ));
      }
      results.push(result);
    }
  }

  const runs = selection.runIds.map((id) => findById(packet.runs, id));
  const productivityByRun = new Map();
  for (const run of runs) {
    const activity = chooseMeasurement(run, 'enzyme_activity', selection);
    if (activity.ambiguous) {
      diagnostics.push(diagnostic(
        `$.runs.${run.id}.enzyme_activity`,
        'AMBIGUOUS_SELECTION',
        ambiguityLimitation('enzyme_activity', activity.candidateIds),
        'error'
      ));
      const blocked = blockedResult('volumetric_productivity', run.id, 'invalid_inputs', ambiguityCodes(activity.candidateIds), [
        ambiguityLimitation('enzyme_activity', activity.candidateIds)
      ], fingerprint);
      productivityByRun.set(run.id, blocked);
      results.push(blocked);
    } else {
      const performance = evaluateRunPerformance(run);
      productivityByRun.set(run.id, performance.volumetricProductivity);
      results.push(performance.volumetricProductivity);
    }
  }
  for (const run of runs) {
    const activity = chooseMeasurement(run, 'enzyme_activity', selection);
    const substrate = chooseMeasurement(run, 'substrate_mass_concentration', selection);
    const hits = [
      activity.ambiguous ? { kind: 'enzyme_activity', candidateIds: activity.candidateIds } : null,
      substrate.ambiguous ? { kind: 'substrate_mass_concentration', candidateIds: substrate.candidateIds } : null
    ].filter(Boolean);
    if (hits.length > 0) {
      for (const hit of hits) {
        diagnostics.push(diagnostic(
          `$.runs.${run.id}.${hit.kind}`,
          'AMBIGUOUS_SELECTION',
          ambiguityLimitation(hit.kind, hit.candidateIds),
          'error'
        ));
      }
      results.push(blockedResult(
        'fermentation_yield',
        run.id,
        'invalid_inputs',
        ambiguityCodes(hits.flatMap((hit) => hit.candidateIds)),
        hits.map((hit) => ambiguityLimitation(hit.kind, hit.candidateIds)),
        fingerprint
      ));
    } else {
      const performance = evaluateRunPerformance(run);
      results.push(withUpstream(performance.fermentationYield, [productivityByRun.get(run.id)]));
    }
  }

  if (!selection.cohortRunIds || selection.cohortRunIds.length === 0) {
    results.push(blockedResult('batch_variability', contextId, 'missing_inputs', ['COHORT_REQUIRED'], [
      'An explicit cohortRunIds list is required. Runs are not grouped automatically.'
    ], fingerprint));
  } else {
    const cohortRuns = selection.cohortRunIds.map((id) => findById(packet.runs, id));
    const lots = new Set(cohortRuns.map((run) => run.feedstockLotId));
    if (lots.size !== 1) {
      results.push(blockedResult('batch_variability', contextId, 'incompatible_basis', ['MIXED_COHORT_LOTS'], [
        'Cohort runs do not share one feedstock lot. Lots are not blended.'
      ], fingerprint));
    } else {
      const lotId = [...lots][0];
      const prepared = cohortRuns.map((run) => ({
        run,
        activity: chooseMeasurement(run, 'enzyme_activity', selection)
      }));
      const ambiguousActivity = prepared.filter((item) => item.activity.ambiguous);
      if (ambiguousActivity.length > 0) {
        const candidateIds = ambiguousActivity.flatMap((item) => item.activity.candidateIds);
        diagnostics.push(diagnostic(
          '$.selection.cohortRunIds',
          'AMBIGUOUS_SELECTION',
          ambiguityLimitation('enzyme_activity', candidateIds),
          'error'
        ));
        results.push(blockedResult('batch_variability', contextId, 'invalid_inputs', ambiguityCodes(candidateIds), [
          ambiguityLimitation('enzyme_activity', candidateIds)
        ], fingerprint));
      } else {
        const methods = prepared.map((item) => recordedAnalyticalMethod(item.run, item.activity.measurement));
        const modes = prepared.map((item) => recordedOperatingMode(item.run));
        const missing = [];
        if (methods.some((method) => method === null)) {
          missing.push('MISSING_INPUT:analyticalMethod');
        }
        if (modes.some((mode) => mode === null)) {
          missing.push('MISSING_INPUT:operatingMode');
        }
        if (missing.length > 0) {
          results.push(blockedResult('batch_variability', contextId, 'missing_inputs', missing, [
            'Cohort analyticalMethod and runRole are read from the run or measurement record. They are not invented.'
          ], fingerprint));
        } else if (new Set(methods).size !== 1) {
          results.push(blockedResult('batch_variability', contextId, 'invalid_inputs', ['COHORT_METHOD_MISMATCH'], [
            'Cohort runs do not share one analyticalMethod. Methods are not blended.'
          ], fingerprint));
        } else if (new Set(modes).size !== 1) {
          results.push(blockedResult('batch_variability', contextId, 'invalid_inputs', ['COHORT_MODE_MISMATCH'], [
            'Cohort runs do not share one runRole. Operating modes are not blended.'
          ], fingerprint));
        } else {
          const analyticalMethod = methods[0];
          const operatingMode = modes[0];
          const cohort = {
            populationId: lotId,
            statisticId: 'endpoint_enzyme_activity',
            analyticalMethod,
            operatingMode,
            groupingKey: 'feedstockLotId',
            groupingValue: lotId,
            runs: prepared.map((item) => {
              const quantity = item.activity.measurement && item.activity.measurement.quantity;
              return {
                runId: item.run.id,
                value: quantity ? quantity.value : null,
                unit: quantity ? quantity.unit : null,
                assayUnit: 'U/mL',
                analyticalMethod,
                operatingMode,
                groupingValue: item.run.feedstockLotId,
                independent: item.run.independent,
                sourceRef: quantity ? quantity.sourceRef : null
              };
            })
          };
          results.push(evaluateBatchVariability({ cohort }, contextId).result);
        }
      }
    }
  }

  const thermalRecord = slice || target;
  const thermal = evaluateThermalEvidence(thermalRecord, thermalRecord.id || target.id, selection.evaluationSelections);
  if (thermal.thermalDifference.diagnosticCodes.includes('AMBIGUOUS_SELECTION')) {
    diagnostics.push(diagnostic(
      `$.results.${thermal.thermalDifference.resultId}`,
      'AMBIGUOUS_SELECTION',
      thermal.thermalDifference.assumptions.find((line) => line.startsWith('AMBIGUOUS_SELECTION')) || 'cooling_duty has more than one measurement.',
      'error'
    ));
  }
  results.push(thermal.modelDuty);
  results.push(thermal.thermalDifference);

  const order = new Map(FORMULA_ORDER.map((id, index) => [id, index]));
  results.sort((left, right) => {
    const formulaDelta = order.get(left.formulaId) - order.get(right.formulaId);
    if (formulaDelta !== 0) {
      return formulaDelta;
    }
    return left.contextId < right.contextId ? -1 : left.contextId > right.contextId ? 1 : left.resultId < right.resultId ? -1 : 1;
  });

  const documents = {
    'vessel-profiles.json': { vessels: packet.vessels },
    'design-basis.json': packet.designBasis,
    'manufacturing-target.json': packet.manufacturingTarget,
    'pilot-runs.json': { runs },
    'feedstock-lots.json': { lots: packet.lots },
    'downstream-profile.json': packet.downstream
  };
  const quality = evaluateScenarioQuality(documents, selection.manufacturingSliceId ?? null, selection.evaluationSelections);
  const sourcePowerHits = ambiguousHits(source, powerInputs);
  const targetPowerHits = ambiguousHits(target, powerInputs);
  const sourceTipHits = ambiguousHits(source, tipInputs);
  const targetTipHits = ambiguousHits(target, tipInputs);
  function compared(kind) {
    const left = chooseMeasurement(source, kind, selection);
    const right = chooseMeasurement(target, kind, selection);
    if (left.ambiguous || right.ambiguous) {
      const ids = [...(left.ambiguous ? left.candidateIds : []), ...(right.ambiguous ? right.candidateIds : [])];
      return absentComparison('invalid_inputs', ambiguityCodes(ids), ambiguityLimitation(kind, ids));
    }
    return compareQuantities(measurementQuantity(left.measurement), measurementQuantity(right.measurement));
  }
  const comparisons = {
    nameplateQuotient: nameplate,
    workingVolume: compared('working_volume'),
    nominalVolume: compared('nominal_volume'),
    impellerPower: compared('impeller_power'),
    specificPower: sourcePowerHits.length > 0 || targetPowerHits.length > 0
      ? absentComparison('invalid_inputs', ['AMBIGUOUS_SELECTION'], 'Specific power comparison waits until every consumed power input is unambiguous.')
      : compareQuantities(descriptor(sourceMechanics.specificPower, 'specific_power_input'), descriptor(targetMechanics.specificPower, 'specific_power_input')),
    tipSpeed: sourceTipHits.length > 0 || targetTipHits.length > 0
      ? absentComparison('invalid_inputs', ['AMBIGUOUS_SELECTION'], 'Tip-speed comparison waits until every consumed speed and diameter input is unambiguous.')
      : compareQuantities(descriptor(sourceMechanics.tipSpeed, 'impeller_tip_speed'), descriptor(targetMechanics.tipSpeed, 'impeller_tip_speed'))
  };

  return {
    schemaVersion: '2.0.0',
    dataClass: 'synthetic_demo',
    contextId,
    engineVersion: ENGINE_VERSION,
    inputFingerprint: fingerprint,
    nonAuthorityStatement: NON_AUTHORITY_STATEMENT,
    humanReviewDisposition: 'pending_human_review',
    results: results.map(stampResult),
    reportedEvidence: [
      ...reportedFrom(source, source.id),
      ...reportedFrom(target, target.id),
      ...(slice ? reportedFrom(slice, slice.id) : [])
    ],
    comparisons,
    evidenceCoverage: quality.evidenceCoverage,
    engineeringCompatibility: quality.engineeringCompatibility,
    feedstockSpread: quality.feedstockSpread,
    diagnostics
  };
}
