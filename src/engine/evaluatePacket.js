// Packet orchestration.
// Formulas run only after the packet and the explicit selection validate.
// No Forge SDK, network, storage, or clock is used. asOf is caller-supplied.

import { createHash } from 'node:crypto';

import { validatePacket } from '../domain/validatePacket.js';
import { compareQuantities } from './compare.js';
import { inspectFormula } from './registry.js';
import { evaluateVesselMechanics } from './mechanical.js';
import { evaluateOxygenEvidence } from './oxygen.js';
import { evaluateBatchVariability, evaluateRunPerformance } from './performance.js';
import { evaluateScenarioQuality } from './quality.js';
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

function measurementsOf(record, kind) {
  return (record && record.measurements ? record.measurements : []).filter((item) => item.quantityKind === kind);
}

function chooseMeasurement(record, kind, selection) {
  const found = measurementsOf(record, kind);
  if (found.length === 0) {
    return { measurement: null, ambiguous: false };
  }
  if (found.length === 1) {
    return { measurement: found[0], ambiguous: false };
  }
  const chosenId = selection.evaluationSelections[kind];
  const chosen = found.find((item) => item.id === chosenId);
  if (!chosen) {
    return { measurement: null, ambiguous: true };
  }
  return { measurement: chosen, ambiguous: false };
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
    comparisons: {},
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

  const source = findById(packet.vessels, selection.sourceVesselId);
  const target = findById(packet.vessels, selection.targetVesselId);
  const sourceAmbiguous = ['impeller_power', 'working_volume', 'rotational_speed', 'impeller_diameter']
    .some((kind) => chooseMeasurement(source, kind, selection).ambiguous);
  const targetAmbiguous = ['impeller_power', 'working_volume', 'rotational_speed', 'impeller_diameter']
    .some((kind) => chooseMeasurement(target, kind, selection).ambiguous);
  const results = [];
  const sourceMechanics = sourceAmbiguous ? null : evaluateVesselMechanics(source);
  const targetMechanics = targetAmbiguous ? null : evaluateVesselMechanics(target);
  if (sourceAmbiguous || targetAmbiguous) {
    diagnostics.push(diagnostic('$.selection.evaluationSelections', 'AMBIGUOUS_SELECTION', 'More than one measurement matches a mechanical input. Name the measurement id. The larger value is not chosen.', 'error'));
  }
  for (const [vessel, mechanics, ambiguous] of [[source, sourceMechanics, sourceAmbiguous], [target, targetMechanics, targetAmbiguous]]) {
    if (ambiguous) {
      results.push(blockedResult('specific_power_input', vessel.id, 'invalid_inputs', ['AMBIGUOUS_SELECTION'], ['Ambiguous mechanical inputs were not evaluated.'], fingerprint));
      results.push(blockedResult('impeller_tip_speed', vessel.id, 'invalid_inputs', ['AMBIGUOUS_SELECTION'], ['Ambiguous mechanical inputs were not evaluated.'], fingerprint));
    } else {
      results.push(mechanics.specificPower);
      results.push(mechanics.tipSpeed);
    }
    results.push(inspectFormula('volumetric_mass_transfer_coefficient', {
      volumetric_mass_transfer_coefficient: measurementQuantity(chooseMeasurement(vessel, 'volumetric_mass_transfer_coefficient', selection).measurement)
    }, vessel.id));
  }

  const slice = selection.manufacturingSliceId
    ? packet.manufacturingTarget.scenarios.find((item) => item.scenarioId === selection.manufacturingSliceId)
    : null;
  const oxygenContexts = [
    [source.id, source.measurements],
    [slice ? slice.id : target.id, slice ? slice.measurements : []]
  ];
  for (const [oxygenContext, measurements] of oxygenContexts) {
    const oxygen = evaluateOxygenEvidence(measurements, oxygenContext);
    results.push(oxygen.oxygenTransferRate);
    results.push(oxygen.oxygenUptakeRate);
    results.push(oxygen.dissolvedOxygenBalance);
  }

  const runs = selection.runIds.map((id) => findById(packet.runs, id));
  const productivityByRun = new Map();
  for (const run of runs) {
    const performance = evaluateRunPerformance(run);
    productivityByRun.set(run.id, performance.volumetricProductivity);
    results.push(performance.volumetricProductivity);
  }
  for (const run of runs) {
    const performance = evaluateRunPerformance(run);
    results.push(withUpstream(performance.fermentationYield, [productivityByRun.get(run.id)]));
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
      const cohort = {
        populationId: lotId,
        statisticId: 'endpoint_enzyme_activity',
        analyticalMethod: 'broth_supernatant_endpoint',
        operatingMode: cohortRuns[0].runRole || 'comparable_pilot',
        groupingKey: 'feedstockLotId',
        groupingValue: lotId,
        runs: cohortRuns.map((run) => {
          const activity = (run.measurements || []).find((item) => item.quantityKind === 'enzyme_activity');
          return {
            runId: run.id,
            value: activity && activity.quantity ? activity.quantity.value : null,
            unit: activity && activity.quantity ? activity.quantity.unit : null,
            assayUnit: 'U/mL',
            analyticalMethod: 'broth_supernatant_endpoint',
            operatingMode: run.runRole || 'comparable_pilot',
            groupingValue: run.feedstockLotId,
            independent: true,
            sourceRef: activity && activity.quantity ? activity.quantity.sourceRef : null
          };
        })
      };
      results.push(evaluateBatchVariability({ cohort }, contextId).result);
    }
  }

  const thermalRecord = slice || target;
  const thermal = evaluateThermalEvidence(thermalRecord, thermalRecord.id || target.id);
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
  const quality = evaluateScenarioQuality(documents, selection.manufacturingSliceId || 'D');
  const quotient = packet.designBasis.nominalNameplateQuotient;
  const comparisons = {
    nameplateQuotient: {
      value: quotient.value,
      unit: quotient.unit,
      basis: quotient.basis,
      role: 'label_ratio',
      isWorkingVolumeComparison: false,
      isCriterion: false
    },
    workingVolume: compareQuantities(measurementQuantity(chooseMeasurement(source, 'working_volume', selection).measurement), measurementQuantity(chooseMeasurement(target, 'working_volume', selection).measurement)),
    nominalVolume: compareQuantities(measurementQuantity(chooseMeasurement(source, 'nominal_volume', selection).measurement), measurementQuantity(chooseMeasurement(target, 'nominal_volume', selection).measurement)),
    impellerPower: compareQuantities(measurementQuantity(chooseMeasurement(source, 'impeller_power', selection).measurement), measurementQuantity(chooseMeasurement(target, 'impeller_power', selection).measurement)),
    specificPower: compareQuantities(descriptor(sourceMechanics && sourceMechanics.specificPower, 'specific_power_input'), descriptor(targetMechanics && targetMechanics.specificPower, 'specific_power_input')),
    tipSpeed: compareQuantities(descriptor(sourceMechanics && sourceMechanics.tipSpeed, 'impeller_tip_speed'), descriptor(targetMechanics && targetMechanics.tipSpeed, 'impeller_tip_speed'))
  };

  return {
    schemaVersion: '2.0.0',
    dataClass: 'synthetic_demo',
    contextId,
    engineVersion: ENGINE_VERSION,
    inputFingerprint: fingerprint,
    nonAuthorityStatement: NON_AUTHORITY_STATEMENT,
    humanReviewDisposition: 'pending_human_review',
    results,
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
