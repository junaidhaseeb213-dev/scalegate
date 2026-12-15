// BIO-01, BIO-02, and BIO-03.
// Concentration change, inventory, and formation stay separate metrics.
// Yield is activity per substrate consumed, not a mass yield.
// Cohort statistics describe dispersion. CV% is not a pass/fail limit.
// Inputs are not modified.

import { normalizeTypedQuantity } from '../domain/basis.js';
import { normalizeQuantity } from '../domain/units.js';

const SCHEMA_VERSION = '2.0.0';
const FORMULA_VERSION = '2.0.0';
const DATA_CLASS = 'synthetic_demo';

const CHANGE_LIMITATION = 'Labeled metric: concentration_change_rate. This is not a true volumetric production rate in variable volume.';
const INVENTORY_LIMITATION = 'Labeled metric: net_inventory_change. Working volume is required at each end. Nominal vessel volume is not substituted.';
const ACCUMULATION_LIMITATION = 'Labeled metric: net_inventory_accumulation_rate. This divides net inventory change by the supplied elapsed interval.';
const FORMATION_LIMITATION = 'True formation rate needs documented incoming, removed, and lost activity terms. Inventory change alone is not formation.';
const YIELD_LIMITATION = 'Yield is defined activity change over verified substrate consumed, in U/kg. It is not a mass yield.';
const VARIABILITY_LIMITATION = 'Descriptive dispersion only. CV% is not an acceptable-variability pass/fail threshold.';

const ACCEPTED_NUMERATOR_BASES = new Set(['net_inventory_accumulation', 'validated_formation']);

function fingerprintInputs(inputs) {
  const source = inputs && typeof inputs === 'object' ? inputs : {};
  const body = Object.keys(source).sort().map((key) => {
    const raw = source[key];
    if (raw && typeof raw === 'object' && !Array.isArray(raw) && Object.prototype.hasOwnProperty.call(raw, 'value')) {
      return { key, value: finiteOrToken(raw.value), unit: raw.unit ?? null };
    }
    return { key, value: finiteOrToken(raw), unit: null };
  });
  return JSON.stringify(body);
}

function finiteOrToken(value) {
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return Number.isNaN(value) ? 'NaN' : (value > 0 ? 'Infinity' : '-Infinity');
  }
  if (value === undefined) {
    return null;
  }
  return value;
}

function toInputRecord(key, raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return {
      key,
      value: typeof raw.value === 'number' && Number.isFinite(raw.value) ? raw.value : null,
      unit: typeof raw.unit === 'string' ? raw.unit : null,
      sourceRef: typeof raw.sourceRef === 'string' ? raw.sourceRef : null,
      basis: typeof raw.basis === 'string' ? raw.basis : null
    };
  }
  return {
    key,
    value: typeof raw === 'number' && Number.isFinite(raw) ? raw : null,
    unit: null,
    sourceRef: null,
    basis: null
  };
}

function isMissing(raw) {
  if (raw === undefined || raw === null) {
    return true;
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    if (raw.valueKind === 'absent') {
      return true;
    }
    return !Object.prototype.hasOwnProperty.call(raw, 'value') || raw.value === undefined || raw.value === null;
  }
  return false;
}

function envelope(formulaId, canonicalUnit, contextId, status, value, inputs, extras) {
  const source = inputs && typeof inputs === 'object' ? inputs : {};
  const original = Object.keys(source).sort().flatMap((key) => {
    const raw = source[key];
    if (typeof raw === 'string' || typeof raw === 'boolean' || Array.isArray(raw)) {
      return [];
    }
    return [toInputRecord(key, raw)];
  });
  const sourceRefs = [...new Set(original.map((item) => item.sourceRef).filter((item) => typeof item === 'string'))];
  return {
    schemaVersion: SCHEMA_VERSION,
    resultId: extras.resultId || `s2-0-${formulaId}-${contextId}`,
    formulaId,
    formulaVersion: FORMULA_VERSION,
    contextId,
    status,
    value,
    canonicalUnit,
    inputs: { original, normalized: extras.normalized || [] },
    sourceRefs,
    assumptions: extras.assumptions || [],
    limitations: extras.limitations,
    uncertainty: null,
    diagnosticCodes: extras.diagnosticCodes || [],
    inputFingerprint: fingerprintInputs(source),
    dataClass: DATA_CLASS
  };
}

function blocked(formulaId, contextId, inputs, limitations, status, codes, assumptions, resultId) {
  return envelope(formulaId, null, contextId, status, null, inputs, {
    limitations,
    diagnosticCodes: codes,
    assumptions,
    resultId
  });
}

function activityAmount(activity, volume) {
  return activity.normalizedValue * volume.normalizedValue;
}

function massConversionAttempt(source, raw) {
  const sample = raw && !isMissing(raw) ? raw : { value: 1, unit: 'U/mL', sourceRef: null };
  const typed = normalizeTypedQuantity({
    value: sample.value,
    unit: sample.unit,
    quantityKind: 'enzyme_activity',
    basis: 'enzyme_activity',
    sourceRef: sample.sourceRef
  }, {
    dimension: 'mass_concentration',
    quantityKind: 'protein_mass_concentration',
    assayConversion: source.assayConversion
  });
  if (!typed.ok) {
    return blocked(
      'volumetric_productivity',
      'mass-conversion',
      source,
      ['U/mL is not converted to g/L without a validated assay-specific factor and its sourceRef.'],
      'incompatible_basis',
      [typed.code || 'ASSAY_CONVERSION_BLOCKED'],
      ['Assay lock: enzyme activity stays in U. Protein mass is a different quantity.']
    );
  }
  return null;
}

/**
 * BIO-01. Three separate metrics.
 * concentration_change_rate = (af - ai) / delta_t.
 * net_inventory_change = af*Vf - ai*Vi.
 * formation rate stays missing until incoming, removed, and lost terms are supplied.
 */
export function evaluateVolumetricProductivity(inputs = {}, contextId = 'unscoped') {
  const source = inputs && typeof inputs === 'object' ? inputs : {};
  const massRequested = source.requestedOutput === 'g/L' || source.requestedOutput === 'g/L/h' || source.requestedOutput === 'kg/kg';
  const massConversion = massRequested
    ? massConversionAttempt(source, source.final_activity || source.initial_activity)
    : null;
  const initial = source.initial_activity;
  const finalActivity = source.final_activity;
  const elapsed = source.delta_t;
  const missingChange = [];
  if (isMissing(initial)) {
    missingChange.push('MISSING_INPUT:initial_activity');
  }
  if (isMissing(finalActivity)) {
    missingChange.push('MISSING_INPUT:final_activity');
  }
  if (isMissing(elapsed)) {
    missingChange.push('MISSING_INPUT:delta_t');
  }

  let concentrationChangeRate;
  let initialTyped = null;
  let finalTyped = null;
  let elapsedTyped = null;
  if (missingChange.length > 0) {
    concentrationChangeRate = blocked('volumetric_productivity', contextId, source, [CHANGE_LIMITATION], 'missing_inputs', missingChange, [
      'Missing af, ai, or delta_t is not inferred. Endpoint activity alone is not a rate.'
    ]);
  } else {
    initialTyped = normalizeQuantity(initial, { dimension: 'enzyme_activity_concentration' });
    finalTyped = normalizeQuantity(finalActivity, { dimension: 'enzyme_activity_concentration' });
    elapsedTyped = normalizeQuantity(elapsed, { dimension: 'time' });
    const failed = [initialTyped, finalTyped, elapsedTyped].find((item) => !item.ok);
    if (failed) {
      const massLike = [initial, finalActivity].some((item) => item && (item.unit === 'g/L' || item.quantityKind === 'protein_mass_concentration'));
      concentrationChangeRate = blocked(
        'volumetric_productivity',
        contextId,
        source,
        [CHANGE_LIMITATION],
        massLike ? 'incompatible_basis' : 'invalid_inputs',
        [massLike ? 'ASSAY_CONVERSION_BLOCKED' : failed.code],
        ['Activity must stay on the U/mL assay. It is not rewritten into g/L.']
      );
    } else if (elapsedTyped.normalizedValue <= 0) {
      concentrationChangeRate = blocked('volumetric_productivity', contextId, source, [CHANGE_LIMITATION], 'invalid_inputs', ['INVALID_INPUT:delta_t'], [
        'Elapsed time must be greater than zero.'
      ]);
    } else {
      const value = (finalTyped.normalizedValue - initialTyped.normalizedValue) / elapsedTyped.normalizedValue;
      concentrationChangeRate = envelope('volumetric_productivity', 'U/(m3*s)', contextId, 'calculated', value, source, {
        limitations: [CHANGE_LIMITATION],
        assumptions: ['Metric label: concentration_change_rate. (af - ai) / delta_t. Not a variable-volume production rate.'],
        normalized: [
          { key: 'initial_activity', value: initialTyped.normalizedValue, unit: 'U/m3', sourceRef: initial.sourceRef ?? null, basis: initial.basis ?? 'enzyme_activity' },
          { key: 'final_activity', value: finalTyped.normalizedValue, unit: 'U/m3', sourceRef: finalActivity.sourceRef ?? null, basis: finalActivity.basis ?? 'enzyme_activity' },
          { key: 'delta_t', value: elapsedTyped.normalizedValue, unit: 's', sourceRef: elapsed.sourceRef ?? null, basis: elapsed.basis ?? null }
        ],
        resultId: `s2-0-volumetric_productivity-concentration-change-${contextId}`
      });
    }
  }

  const inventory = evaluateInventory(source, contextId, initialTyped, finalTyped, elapsedTyped);
  const formationRate = evaluateFormation(source, contextId, inventory);
  return {
    concentrationChangeRate: massConversion || concentrationChangeRate,
    netInventoryChange: inventory.change,
    netAccumulationRate: inventory.rate,
    formationRate,
    massConversion: massConversion || blocked(
      'volumetric_productivity',
      contextId,
      source,
      ['No mass conversion was requested.'],
      'not_applicable',
      ['MASS_CONVERSION_NOT_REQUESTED'],
      [],
      `s2-0-volumetric_productivity-mass-${contextId}`
    ),
    endpointObservation: source.endpoint_activity || source.endpointObservation || null
  };
}

function evaluateInventory(source, contextId, initialTyped, finalTyped, elapsedTyped) {
  const initialVolume = source.initial_working_volume;
  const finalVolume = source.final_working_volume;
  const initialActivity = initialTyped && initialTyped.ok
    ? initialTyped
    : (isMissing(source.initial_activity) ? null : normalizeQuantity(source.initial_activity, { dimension: 'enzyme_activity_concentration' }));
  const finalActivity = finalTyped && finalTyped.ok
    ? finalTyped
    : (isMissing(source.final_activity) ? null : normalizeQuantity(source.final_activity, { dimension: 'enzyme_activity_concentration' }));
  const elapsed = elapsedTyped && elapsedTyped.ok
    ? elapsedTyped
    : (isMissing(source.delta_t) ? null : normalizeQuantity(source.delta_t, { dimension: 'time' }));
  const missing = [];
  if (!initialActivity || !initialActivity.ok) {
    missing.push('MISSING_INPUT:initial_activity');
  }
  if (!finalActivity || !finalActivity.ok) {
    missing.push('MISSING_INPUT:final_activity');
  }
  if (isMissing(initialVolume)) {
    missing.push('MISSING_INPUT:initial_working_volume');
  }
  if (isMissing(finalVolume)) {
    missing.push('MISSING_INPUT:final_working_volume');
  }
  if (missing.length > 0) {
    const change = blocked('volumetric_productivity', contextId, source, [INVENTORY_LIMITATION], 'missing_inputs', missing, [
      'Vi and Vf are not inferred and nominal volume is not used.'
    ], `s2-0-volumetric_productivity-inventory-${contextId}`);
    return { change, rate: blocked('volumetric_productivity', contextId, source, [ACCUMULATION_LIMITATION], 'missing_inputs', missing.concat(isMissing(source.delta_t) ? ['MISSING_INPUT:delta_t'] : []), [], `s2-0-volumetric_productivity-accumulation-${contextId}`), amount: null };
  }
  const initialVolumeTyped = normalizeTypedQuantity(initialVolume, { dimension: 'volume', quantityKind: 'working_volume' });
  const finalVolumeTyped = normalizeTypedQuantity(finalVolume, { dimension: 'volume', quantityKind: 'working_volume' });
  if (!initialVolumeTyped.ok || !finalVolumeTyped.ok) {
    const failed = initialVolumeTyped.ok ? finalVolumeTyped : initialVolumeTyped;
    const change = blocked('volumetric_productivity', contextId, source, [INVENTORY_LIMITATION], 'incompatible_basis', [failed.code || 'BASIS_MISMATCH'], [
      'Inventory volume must be working volume. Nominal or total volume is rejected.'
    ], `s2-0-volumetric_productivity-inventory-${contextId}`);
    return { change, rate: change, amount: null };
  }
  if (initialVolumeTyped.normalizedValue < 0 || finalVolumeTyped.normalizedValue < 0) {
    const change = blocked('volumetric_productivity', contextId, source, [INVENTORY_LIMITATION], 'invalid_inputs', ['INVALID_INPUT:working_volume'], [], `s2-0-volumetric_productivity-inventory-${contextId}`);
    return { change, rate: change, amount: null };
  }
  const amount = activityAmount(finalActivity, finalVolumeTyped) - activityAmount(initialActivity, initialVolumeTyped);
  const change = envelope('volumetric_productivity', 'U', contextId, 'calculated', amount, source, {
    limitations: [INVENTORY_LIMITATION],
    assumptions: ['Metric label: net_inventory_change. af*Vf - ai*Vi, with activity in U and working volume in m3.'],
    resultId: `s2-0-volumetric_productivity-inventory-${contextId}`
  });
  if (!elapsed || !elapsed.ok) {
    return {
      change,
      amount,
      rate: blocked('volumetric_productivity', contextId, source, [ACCUMULATION_LIMITATION], 'missing_inputs', ['MISSING_INPUT:delta_t'], [
        'Net inventory change does not invent an elapsed time.'
      ], `s2-0-volumetric_productivity-accumulation-${contextId}`)
    };
  }
  if (elapsed.normalizedValue <= 0) {
    return {
      change,
      amount,
      rate: blocked('volumetric_productivity', contextId, source, [ACCUMULATION_LIMITATION], 'invalid_inputs', ['INVALID_INPUT:delta_t'], [], `s2-0-volumetric_productivity-accumulation-${contextId}`)
    };
  }
  const rateValue = amount / elapsed.normalizedValue;
  return {
    change,
    amount,
    rate: envelope('volumetric_productivity', 'U/s', contextId, 'calculated', rateValue, source, {
      limitations: [ACCUMULATION_LIMITATION],
      assumptions: ['Metric label: net_inventory_accumulation_rate. (af*Vf - ai*Vi) / delta_t.'],
      resultId: `s2-0-volumetric_productivity-accumulation-${contextId}`
    })
  };
}

function evaluateFormation(source, contextId, inventory) {
  const incoming = source.activity_incoming;
  const removed = source.activity_removed;
  const lost = source.activity_lost;
  const missing = [];
  if (isMissing(incoming)) {
    missing.push('MISSING_INPUT:activity_incoming');
  }
  if (isMissing(removed)) {
    missing.push('MISSING_INPUT:activity_removed');
  }
  if (isMissing(lost)) {
    missing.push('MISSING_INPUT:activity_lost');
  }
  if (inventory.amount === null || inventory.amount === undefined) {
    missing.push('MISSING_INPUT:net_inventory_change');
  }
  if (isMissing(source.delta_t)) {
    missing.push('MISSING_INPUT:delta_t');
  }
  if (missing.length > 0) {
    return blocked('volumetric_productivity', contextId, source, [FORMATION_LIMITATION], 'missing_inputs', missing, [
      'Formation rate is not inferred from a concentration change or from nominal volume.'
    ], `s2-0-volumetric_productivity-formation-${contextId}`);
  }
  const incomingTyped = normalizeQuantity(incoming, { dimension: 'enzyme_activity_amount' });
  const removedTyped = normalizeQuantity(removed, { dimension: 'enzyme_activity_amount' });
  const lostTyped = normalizeQuantity(lost, { dimension: 'enzyme_activity_amount' });
  const failed = [incomingTyped, removedTyped, lostTyped].find((item) => !item.ok);
  if (failed) {
    return blocked('volumetric_productivity', contextId, source, [FORMATION_LIMITATION], 'invalid_inputs', [failed.code], [], `s2-0-volumetric_productivity-formation-${contextId}`);
  }
  const elapsedTyped = normalizeQuantity(source.delta_t, { dimension: 'time' });
  if (!elapsedTyped.ok || elapsedTyped.normalizedValue <= 0) {
    return blocked('volumetric_productivity', contextId, source, [FORMATION_LIMITATION], 'invalid_inputs', ['INVALID_INPUT:delta_t'], [], `s2-0-volumetric_productivity-formation-${contextId}`);
  }
  const formed = inventory.amount - incomingTyped.normalizedValue + removedTyped.normalizedValue + lostTyped.normalizedValue;
  return envelope('volumetric_productivity', 'U/s', contextId, 'calculated_with_assumptions', formed / elapsedTyped.normalizedValue, source, {
    limitations: [FORMATION_LIMITATION],
    assumptions: ['Formation = inventory change - incoming + removed + lost, then divided by delta_t.'],
    resultId: `s2-0-volumetric_productivity-formation-${contextId}`
  });
}

function substrateConsumed(source) {
  if (!isMissing(source.substrate_consumed)) {
    return { raw: source.substrate_consumed, fromBalance: false };
  }
  const parts = ['substrate_initial', 'substrate_final', 'substrate_fed', 'substrate_removed'];
  if (parts.every((key) => !isMissing(source[key]))) {
    return { balance: true, parts };
  }
  return { missing: true, fedOnly: !isMissing(source.substrate_fed) };
}

/**
 * BIO-02. Y = defined activity change / substrate consumed.
 * Canonical result is U/kg. U/g is the same yield times 1000 in the registry direction U/g -> U/kg.
 */
export function evaluateFermentationYield(inputs = {}, contextId = 'unscoped') {
  const source = inputs && typeof inputs === 'object' ? inputs : {};
  if (source.requestedOutput === 'kg/kg') {
    const gate = source.assayConversion;
    const valid = Boolean(gate) && gate.validated === true && typeof gate.sourceRef === 'string' && gate.sourceRef.length > 0 && typeof gate.factorKgPerU === 'number' && Number.isFinite(gate.factorKgPerU) && gate.factorKgPerU > 0;
    if (!valid) {
      return blocked('fermentation_yield', contextId, source, [YIELD_LIMITATION], 'incompatible_basis', ['ASSAY_CONVERSION_BLOCKED'], [
        'Mass yield kg/kg is not emitted without a validated activity-to-mass factor and sourceRef.'
      ]);
    }
  }
  const numerator = source.activity_numerator;
  const consumedInfo = substrateConsumed(source);
  const missingCodes = [];
  if (isMissing(numerator)) {
    missingCodes.push('MISSING_INPUT:activity_numerator');
  }
  if (consumedInfo.missing) {
    missingCodes.push('MISSING_INPUT:substrate_consumed');
  }
  if (missingCodes.length > 0) {
    return blocked('fermentation_yield', contextId, source, [YIELD_LIMITATION], 'missing_inputs', missingCodes, [
      'The numerator must be net_inventory_accumulation or validated_formation in U.',
      consumedInfo.fedOnly
        ? 'substrate_fed alone is not substrate consumed. Residual and removal terms are missing.'
        : 'Substrate consumed is missing. A concentration is not a consumed mass.'
    ]);
  }
  if (!ACCEPTED_NUMERATOR_BASES.has(numerator.basis)) {
    return blocked('fermentation_yield', contextId, source, [YIELD_LIMITATION], 'incompatible_basis', ['BASIS_MISMATCH'], [
      'Numerator basis must be net_inventory_accumulation or validated_formation.'
    ]);
  }
  const numeratorTyped = normalizeQuantity(numerator, { dimension: 'enzyme_activity_amount' });
  if (!numeratorTyped.ok) {
    return blocked('fermentation_yield', contextId, source, [YIELD_LIMITATION], 'invalid_inputs', [numeratorTyped.code], []);
  }
  let consumedTyped;
  if (consumedInfo.fromBalance === false) {
    if (numerator.substrateIdentity && consumedInfo.raw.substrateIdentity && numerator.substrateIdentity !== consumedInfo.raw.substrateIdentity) {
      return blocked('fermentation_yield', contextId, source, [YIELD_LIMITATION], 'incompatible_basis', ['SUBSTRATE_IDENTITY_MISMATCH'], []);
    }
    if (numerator.intervalId && consumedInfo.raw.intervalId && numerator.intervalId !== consumedInfo.raw.intervalId) {
      return blocked('fermentation_yield', contextId, source, [YIELD_LIMITATION], 'incompatible_basis', ['CONTEXT_MISMATCH'], []);
    }
    if (consumedInfo.raw.basis && consumedInfo.raw.basis !== 'substrate_mass' && consumedInfo.raw.basis !== 'substrate_consumed') {
      return blocked('fermentation_yield', contextId, source, [YIELD_LIMITATION], 'incompatible_basis', ['BASIS_MISMATCH'], [
        'Substrate consumed must be substrate mass, not another species.'
      ]);
    }
    consumedTyped = normalizeQuantity(consumedInfo.raw, { dimension: 'mass' });
  } else {
    const typedParts = consumedInfo.parts.map((key) => normalizeQuantity(source[key], { dimension: 'mass' }));
    const failed = typedParts.find((item) => !item.ok);
    if (failed) {
      return blocked('fermentation_yield', contextId, source, [YIELD_LIMITATION], 'invalid_inputs', [failed.code], []);
    }
    const [initial, finalMass, fed, removed] = typedParts.map((item) => item.normalizedValue);
    consumedTyped = { ok: true, normalizedValue: initial + fed - finalMass - removed, canonicalUnit: 'kg' };
  }
  if (!consumedTyped.ok) {
    return blocked('fermentation_yield', contextId, source, [YIELD_LIMITATION], 'invalid_inputs', [consumedTyped.code], []);
  }
  if (consumedTyped.normalizedValue <= 0) {
    return blocked('fermentation_yield', contextId, source, [YIELD_LIMITATION], 'invalid_inputs', ['INVALID_INPUT:substrate_consumed'], [
      'Substrate consumed must be greater than zero.'
    ]);
  }
  const value = numeratorTyped.normalizedValue / consumedTyped.normalizedValue;
  return envelope('fermentation_yield', 'U/kg', contextId, 'calculated', value, source, {
    limitations: [YIELD_LIMITATION],
    assumptions: [
      `Numerator basis: ${numerator.basis}.`,
      'Canonical unit U/kg. Divide by 1000 for U/g.',
      'This is an activity yield, not kg/kg.'
    ],
    normalized: [
      { key: 'activity_numerator', value: numeratorTyped.normalizedValue, unit: 'U', sourceRef: numerator.sourceRef ?? null, basis: numerator.basis },
      { key: 'substrate_consumed', value: consumedTyped.normalizedValue, unit: 'kg', sourceRef: consumedInfo.raw ? consumedInfo.raw.sourceRef ?? null : null, basis: 'substrate_consumed' }
    ]
  });
}

function excludeReason(run, cohort, seen) {
  if (seen.has(run.runId) || run.independent === false || run.aliquotOf) {
    return 'repeated_aliquot_does_not_increase_n';
  }
  if (run.analyticalMethod !== cohort.analyticalMethod) {
    return `excluded_analytical_method:${run.analyticalMethod || 'missing'}`;
  }
  if (run.operatingMode !== cohort.operatingMode) {
    return `excluded_operating_mode:${run.operatingMode || 'missing'}`;
  }
  if (run.groupingValue !== cohort.groupingValue) {
    return `excluded_grouping_key:${cohort.groupingKey}:${run.groupingValue || 'missing'}`;
  }
  if (run.unit !== 'U/mL' && run.assayUnit !== 'U/mL') {
    return `excluded_assay_unit:${run.unit || run.assayUnit || 'missing'}`;
  }
  return null;
}

/**
 * BIO-03. Sample mean, sample standard deviation, and CV% for an explicit cohort.
 * Without a cohort object the result stays blocked.
 */
export function evaluateBatchVariability(inputs = {}, contextId = 'unscoped') {
  const source = inputs && typeof inputs === 'object' ? inputs : {};
  const cohort = source.cohort;
  if (!cohort || typeof cohort !== 'object' || !Array.isArray(cohort.runs)) {
    const result = blocked('batch_variability', contextId, source, [VARIABILITY_LIMITATION], 'missing_inputs', ['COHORT_REQUIRED'], [
      'An explicit cohort is required. Endpoint values are not grouped by guessing a lot.'
    ]);
    return { result, mean: null, standardDeviation: null, coefficientOfVariationPercent: null, n: 0, excluded: [], includedRunIds: [] };
  }
  const required = ['populationId', 'statisticId', 'analyticalMethod', 'operatingMode', 'groupingKey', 'groupingValue'];
  const missingCohort = required.filter((key) => typeof cohort[key] !== 'string' || cohort[key].length === 0);
  if (missingCohort.length > 0) {
    const result = blocked('batch_variability', contextId, source, [VARIABILITY_LIMITATION], 'missing_inputs', missingCohort.map((key) => `MISSING_INPUT:${key}`), []);
    return { result, mean: null, standardDeviation: null, coefficientOfVariationPercent: null, n: 0, excluded: cohort.excluded || [], includedRunIds: [] };
  }
  const excluded = Array.isArray(cohort.excluded) ? cohort.excluded.map((item) => ({ ...item })) : [];
  const included = [];
  const seen = new Set();
  for (const run of cohort.runs) {
    const reason = excludeReason(run, cohort, seen);
    if (reason) {
      excluded.push({ runId: run.runId || null, reason });
      if (run.runId) {
        seen.add(run.runId);
      }
      continue;
    }
    const typed = normalizeQuantity(run, { dimension: 'enzyme_activity_concentration' });
    if (!typed.ok) {
      excluded.push({ runId: run.runId || null, reason: `excluded_assay_unit:${typed.code}` });
      continue;
    }
    seen.add(run.runId);
    included.push({ run, typed });
  }
  const n = included.length;
  const baseAssumptions = [
    `Cohort ${cohort.populationId}. Statistic ${cohort.statisticId}.`,
    `Grouping ${cohort.groupingKey}=${cohort.groupingValue}.`,
    ...excluded.map((item) => `Excluded ${item.runId || 'run'}: ${item.reason}.`)
  ];
  if (n < 2) {
    const mean = n === 1
      ? envelope('batch_variability', 'U/m3', contextId, 'calculated', included[0].typed.normalizedValue, source, {
        limitations: [VARIABILITY_LIMITATION],
        assumptions: baseAssumptions.concat(['n = 1. Sample SD and CV% need at least two independent runs.']),
        diagnosticCodes: ['N_TOO_SMALL'],
        resultId: `s2-0-batch_variability-mean-${contextId}`
      })
      : null;
    const blockedStat = blocked('batch_variability', contextId, source, [VARIABILITY_LIMITATION], 'invalid_inputs', ['N_TOO_SMALL'], baseAssumptions, `s2-0-batch_variability-${contextId}`);
    return {
      result: blockedStat,
      mean,
      standardDeviation: null,
      coefficientOfVariationPercent: null,
      n,
      excluded,
      includedRunIds: included.map((item) => item.run.runId)
    };
  }
  const values = included.map((item) => item.typed.normalizedValue);
  const meanValue = values.reduce((sum, value) => sum + value, 0) / n;
  const sumSquares = values.reduce((sum, value) => sum + ((value - meanValue) ** 2), 0);
  const sdValue = Math.sqrt(sumSquares / (n - 1));
  const mean = envelope('batch_variability', 'U/m3', contextId, 'calculated', meanValue, source, {
    limitations: [VARIABILITY_LIMITATION],
    assumptions: baseAssumptions.concat([`n = ${n}. mean = sum(x_i) / n.`]),
    resultId: `s2-0-batch_variability-mean-${contextId}`
  });
  const standardDeviation = envelope('batch_variability', 'U/m3', contextId, 'calculated', sdValue, source, {
    limitations: [VARIABILITY_LIMITATION],
    assumptions: baseAssumptions.concat(['Sample SD uses divisor n - 1.']),
    resultId: `s2-0-batch_variability-sd-${contextId}`
  });
  let threshold = null;
  if (cohort.nearZeroThreshold && !isMissing(cohort.nearZeroThreshold)) {
    const typedThreshold = normalizeQuantity(cohort.nearZeroThreshold, { dimension: 'enzyme_activity_concentration' });
    if (typedThreshold.ok) {
      threshold = typedThreshold.normalizedValue;
    }
  }
  const nearZero = meanValue <= 0 || (threshold !== null && meanValue <= threshold);
  if (nearZero) {
    const coefficientOfVariationPercent = blocked('batch_variability', contextId, source, [VARIABILITY_LIMITATION], 'invalid_inputs', ['CV_BLOCKED_NEAR_ZERO_MEAN'], baseAssumptions.concat([
      'Mean is zero or at or below the documented near-zero threshold, so CV% is not reported.'
    ]), `s2-0-batch_variability-cv-${contextId}`);
    return {
      result: coefficientOfVariationPercent,
      mean,
      standardDeviation,
      coefficientOfVariationPercent,
      n,
      excluded,
      includedRunIds: included.map((item) => item.run.runId)
    };
  }
  const cv = 100 * sdValue / meanValue;
  const coefficientOfVariationPercent = envelope('batch_variability', '%', contextId, 'calculated', cv, source, {
    limitations: [VARIABILITY_LIMITATION],
    assumptions: baseAssumptions.concat(['CV% = 100 * SD / mean. Descriptive dispersion only.']),
    resultId: `s2-0-batch_variability-cv-${contextId}`
  });
  return {
    result: coefficientOfVariationPercent,
    mean,
    standardDeviation,
    coefficientOfVariationPercent,
    n,
    excluded,
    includedRunIds: included.map((item) => item.run.runId)
  };
}

function endpointFromRun(run) {
  const measurement = (run.measurements || []).find((item) => item.quantityKind === 'enzyme_activity');
  if (!measurement) {
    return null;
  }
  return {
    runId: run.id,
    value: measurement.quantity.value,
    unit: measurement.quantity.unit,
    basis: measurement.quantity.basis,
    sourceRef: measurement.quantity.sourceRef,
    feedstockLotId: run.feedstockLotId,
    startedAt: run.startedAt,
    endedAt: run.endedAt
  };
}

/** Read S1 runs without inventing a cohort, a clock interval, or substrate consumed. */
export function evaluateRunPerformance(run) {
  const endpoint = endpointFromRun(run);
  const substrate = (run.measurements || []).find((item) => item.quantityKind === 'substrate_mass_concentration');
  const productivity = evaluateVolumetricProductivity({
    endpoint_activity: endpoint,
    initial_activity: null,
    final_activity: null,
    delta_t: null
  }, run.id);
  const yieldResult = evaluateFermentationYield({
    endpoint_activity: endpoint,
    substrate_concentration: substrate ? {
      value: substrate.quantity.value,
      unit: substrate.quantity.unit,
      basis: substrate.quantity.basis,
      sourceRef: substrate.quantity.sourceRef
    } : null
  }, run.id);
  const variability = evaluateBatchVariability({}, run.id);
  return {
    endpointObservation: endpoint,
    volumetricProductivity: productivity.concentrationChangeRate,
    fermentationYield: yieldResult,
    batchVariability: variability.result
  };
}
