// THERM-01 heat_removal_comparison.
// Q = U*A*delta_T_lm is a model duty. Rated cooling duty stays documented evidence.
// Capacity minus demand is a descriptive difference, not a cooling approval.
// Inputs are not modified.

import { normalizeTypedQuantity } from '../domain/basis.js';
import { normalizeQuantity } from '../domain/units.js';
import { ambiguityCodes, ambiguityLimitation, resolveMeasurementList } from './measurementSelection.js';

const SCHEMA_VERSION = '2.0.0';
const FORMULA_VERSION = '2.0.0';
const DATA_CLASS = 'synthetic_demo';
const FORMULA_ID = 'heat_removal_comparison';

const MODEL_LIMITATION = 'Model-calculated heat-transfer duty Q = U*A*delta_T_lm. This is not a rated cooling duty and it is not process heat demand.';
const DIFFERENCE_LIMITATION = 'Descriptive thermal difference: documented capacity minus documented process demand. This is not a validated safety margin or a cooling approval.';

const PLAIN_LMTD_CONFIGURATIONS = new Set([
  'countercurrent',
  'cocurrent',
  'counter_flow',
  'parallel_flow'
]);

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
  return { key, value: typeof raw === 'number' && Number.isFinite(raw) ? raw : null, unit: null, sourceRef: null, basis: null };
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

function hasNonFinite(value, seen = new Set()) {
  if (typeof value === 'number') {
    return !Number.isFinite(value);
  }
  if (!value || typeof value !== 'object' || seen.has(value)) {
    return false;
  }
  seen.add(value);
  const entries = Array.isArray(value) ? value : Object.values(value);
  return entries.some((item) => hasNonFinite(item, seen));
}

function envelope(contextId, status, value, inputs, extras) {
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
    resultId: extras.resultId,
    formulaId: FORMULA_ID,
    formulaVersion: FORMULA_VERSION,
    contextId,
    status,
    value,
    canonicalUnit: status === 'calculated' || status === 'calculated_with_assumptions' ? 'W' : null,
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

function blocked(contextId, inputs, limitations, status, codes, resultId, assumptions = []) {
  return envelope(contextId, status, null, inputs, {
    limitations,
    diagnosticCodes: codes,
    assumptions,
    resultId
  });
}

function dutyRole(raw) {
  const roles = [raw && raw.quantityKind, raw && raw.basis].filter((item) => typeof item === 'string');
  if (roles.includes('rated_duty')) {
    return 'rated_duty';
  }
  if (roles.includes('calculated_duty')) {
    return 'calculated_duty';
  }
  if (roles.includes('process_demand')) {
    return 'process_demand';
  }
  return null;
}

function evidenceRecord(raw, dutyRoleName) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  return {
    role: 'documented_capacity_evidence',
    formulaCalculated: false,
    dutyRole: dutyRoleName,
    value: typeof raw.value === 'number' && Number.isFinite(raw.value) ? raw.value : null,
    unit: typeof raw.unit === 'string' ? raw.unit : null,
    canonicalUnit: 'W',
    basis: typeof raw.basis === 'string' ? raw.basis : dutyRoleName,
    sourceRef: typeof raw.sourceRef === 'string' ? raw.sourceRef : null,
    valueKind: typeof raw.valueKind === 'string' ? raw.valueKind : null,
    equipmentId: raw.equipmentId || null,
    phase: raw.phase || null,
    dutyDefinition: raw.dutyDefinition || null
  };
}

function terminalPair(source) {
  const first = source.delta_T_1;
  const second = source.delta_T_2;
  if (isMissing(first) || isMissing(second)) {
    return { missing: true };
  }
  const left = normalizeQuantity(first, { dimension: 'temperature_difference' });
  const right = normalizeQuantity(second, { dimension: 'temperature_difference' });
  const failed = [left, right].find((item) => !item.ok);
  if (failed) {
    return { blocked: true, status: failed.code === 'DIMENSION_MISMATCH' ? 'incompatible_basis' : 'invalid_inputs', code: failed.code };
  }
  return { ok: true, dt1: left.normalizedValue, dt2: right.normalizedValue };
}

function exchangerGate(configuration) {
  if (typeof configuration !== 'string' || configuration.length === 0) {
    return { status: 'invalid_inputs', code: 'MISSING_INPUT:exchanger_configuration' };
  }
  if (!PLAIN_LMTD_CONFIGURATIONS.has(configuration)) {
    return { status: 'incompatible_basis', code: 'UNSUPPORTED_EXCHANGER_CONFIGURATION' };
  }
  return null;
}

function logMeanTemperatureDifference(dt1, dt2) {
  if (dt1 === dt2) {
    return { value: dt1, equal: true };
  }
  return { value: (dt1 - dt2) / Math.log(dt1 / dt2), equal: false };
}

function evaluateModelDuty(source, contextId) {
  const resultId = `s2-0-${FORMULA_ID}-model-${contextId}`;
  const coefficient = source.overall_heat_transfer_coefficient;
  const area = source.heat_transfer_area;
  const statedLmtd = source.delta_T_lm;
  const missing = [];
  if (isMissing(coefficient)) {
    missing.push('MISSING_INPUT:overall_heat_transfer_coefficient');
  }
  if (isMissing(area)) {
    missing.push('MISSING_INPUT:heat_transfer_area');
  }
  const terminals = terminalPair(source);
  if (isMissing(statedLmtd) && terminals.missing) {
    missing.push('MISSING_INPUT:delta_T_lm');
  }
  if (missing.length > 0) {
    return blocked(contextId, source, [MODEL_LIMITATION], 'missing_inputs', missing, resultId, [
      'U, area, and a temperature difference are not inferred from vessel volume, jacket presence, or a rated cooling slot.'
    ]);
  }
  if (!terminals.missing && terminals.blocked) {
    return blocked(contextId, source, [MODEL_LIMITATION], terminals.status, [terminals.code], resultId);
  }

  let lmtd = null;
  let lmtdAssumption = 'delta_T_lm was supplied as a documented temperature difference.';
  if (!isMissing(statedLmtd)) {
    const typed = normalizeQuantity(statedLmtd, { dimension: 'temperature_difference' });
    if (!typed.ok) {
      return blocked(contextId, source, [MODEL_LIMITATION], typed.code === 'DIMENSION_MISMATCH' ? 'incompatible_basis' : 'invalid_inputs', [typed.code], resultId);
    }
    if (typed.normalizedValue <= 0) {
      return blocked(contextId, source, [MODEL_LIMITATION], 'invalid_inputs', ['INVALID_INPUT:delta_T_lm'], resultId, [
        'A documented log-mean temperature difference must be strictly positive.'
      ]);
    }
    lmtd = typed.normalizedValue;
  } else {
    const gate = exchangerGate(source.exchanger_configuration);
    if (gate) {
      return blocked(contextId, source, [MODEL_LIMITATION], gate.status, [gate.code], resultId, [
        'Terminal differences are not forced through a logarithm, and no correction factor is assumed.'
      ]);
    }
    if (terminals.dt1 <= 0 || terminals.dt2 <= 0) {
      const code = terminals.dt1 * terminals.dt2 < 0
        ? 'TEMPERATURE_CROSS'
        : 'INVALID_INPUT:terminal_temperature_difference';
      return blocked(contextId, source, [MODEL_LIMITATION], 'invalid_inputs', [code], resultId, [
        'Terminal differences must both be strictly positive. A temperature cross is rejected.'
      ]);
    }
    const computed = logMeanTemperatureDifference(terminals.dt1, terminals.dt2);
    lmtd = computed.value;
    lmtdAssumption = computed.equal
      ? 'delta_T_1 equals delta_T_2 and both are positive, so delta_T_lm is that shared difference. The 0/0 logarithm is not evaluated.'
      : 'delta_T_lm = (delta_T_1 - delta_T_2) / ln(delta_T_1 / delta_T_2) for a supported exchanger configuration. No correction factor is applied.';
  }

  if (typeof source.exchanger_configuration === 'string' && source.exchanger_configuration.length > 0 && !PLAIN_LMTD_CONFIGURATIONS.has(source.exchanger_configuration)) {
    return blocked(contextId, source, [MODEL_LIMITATION], 'incompatible_basis', ['UNSUPPORTED_EXCHANGER_CONFIGURATION'], resultId, [
      'An unsupported exchanger configuration is not corrected with an assumed factor.'
    ]);
  }

  const typedU = normalizeQuantity(coefficient, { dimension: 'heat_transfer_coefficient' });
  const typedA = normalizeQuantity(area, { dimension: 'area' });
  const failed = [typedU, typedA].find((item) => !item.ok);
  if (failed) {
    return blocked(contextId, source, [MODEL_LIMITATION], 'invalid_inputs', [failed.code], resultId);
  }
  if (typedU.normalizedValue <= 0 || typedA.normalizedValue <= 0) {
    return blocked(contextId, source, [MODEL_LIMITATION], 'invalid_inputs', ['INVALID_INPUT:heat_transfer_geometry'], resultId);
  }
  const value = typedU.normalizedValue * typedA.normalizedValue * lmtd;
  return envelope(contextId, 'calculated', value, source, {
    limitations: [MODEL_LIMITATION],
    assumptions: [lmtdAssumption, 'Rated cooling duty is not copied into this model result.'],
    normalized: [
      { key: 'overall_heat_transfer_coefficient', value: typedU.normalizedValue, unit: 'W/(m2*K)', sourceRef: coefficient.sourceRef ?? null, basis: coefficient.basis ?? null },
      { key: 'heat_transfer_area', value: typedA.normalizedValue, unit: 'm2', sourceRef: area.sourceRef ?? null, basis: area.basis ?? null },
      { key: 'delta_T_lm', value: lmtd, unit: 'delta_K', sourceRef: statedLmtd && statedLmtd.sourceRef ? statedLmtd.sourceRef : null, basis: 'temperature_difference' }
    ],
    resultId
  });
}

function contextCodes(capacity, demand) {
  const codes = [];
  let mismatch = false;
  for (const key of ['equipmentId', 'phase', 'dutyDefinition']) {
    const left = capacity[key];
    const right = demand[key];
    const leftStated = typeof left === 'string' && left.length > 0;
    const rightStated = typeof right === 'string' && right.length > 0;
    if (!leftStated || !rightStated) {
      codes.push(`MISSING_INPUT:${key}`);
    } else if (left !== right) {
      mismatch = true;
      codes.push(`CONTEXT_MISMATCH:${key}`);
    }
  }
  return { codes, mismatch };
}

function evaluateThermalDifference(source, contextId, capacityRaw) {
  const resultId = `s2-0-${FORMULA_ID}-difference-${contextId}`;
  const demand = source.process_demand;
  if (!capacityRaw || isMissing(capacityRaw)) {
    return blocked(contextId, source, [DIFFERENCE_LIMITATION], 'missing_inputs', ['MISSING_INPUT:documented_capacity'], resultId, [
      'A rated or documented calculated duty is required. Vessel volume does not imply cooling capacity.'
    ]);
  }
  const role = dutyRole(capacityRaw);
  if (role !== 'rated_duty' && role !== 'calculated_duty') {
    return blocked(contextId, source, [DIFFERENCE_LIMITATION], 'incompatible_basis', ['BASIS_MISMATCH'], resultId, [
      'Documented capacity must be rated_duty or calculated_duty. A reported cooling slot is not reused as this formula result.'
    ]);
  }
  if (isMissing(demand)) {
    return blocked(contextId, source, [DIFFERENCE_LIMITATION], 'missing_inputs', ['MISSING_INPUT:process_demand'], resultId, [
      'Process heat demand is absent. The documented capacity is kept as evidence and is not turned into a thermal difference.'
    ]);
  }
  const demandRole = dutyRole(demand);
  if (demandRole !== 'process_demand') {
    return blocked(contextId, source, [DIFFERENCE_LIMITATION], 'incompatible_basis', ['BASIS_MISMATCH'], resultId, [
      'Process demand must stay on the process_demand basis.'
    ]);
  }
  const shared = contextCodes(capacityRaw, demand);
  if (shared.codes.length > 0) {
    return blocked(
      contextId,
      source,
      [DIFFERENCE_LIMITATION],
      shared.mismatch ? 'incompatible_basis' : 'missing_inputs',
      shared.codes,
      resultId,
      ['Capacity and demand must name the same equipment, phase, and duty definition.']
    );
  }
  const typedCapacity = normalizeTypedQuantity(capacityRaw, { dimension: 'power', quantityKind: role });
  const typedDemand = normalizeTypedQuantity(demand, { dimension: 'power', quantityKind: 'process_demand' });
  const failed = [typedCapacity, typedDemand].find((item) => !item.ok);
  if (failed) {
    return blocked(contextId, source, [DIFFERENCE_LIMITATION], failed.code === 'BASIS_MISMATCH' ? 'incompatible_basis' : 'invalid_inputs', [failed.code], resultId);
  }
  return envelope(contextId, 'calculated', typedCapacity.normalizedValue - typedDemand.normalizedValue, source, {
    limitations: [DIFFERENCE_LIMITATION],
    assumptions: [
      `Capacity basis: ${role}. Demand basis: process_demand.`,
      'Metric label: descriptive_thermal_difference. Not a validated safety margin or cooling approval.'
    ],
    normalized: [
      { key: 'documented_capacity', value: typedCapacity.normalizedValue, unit: 'W', sourceRef: capacityRaw.sourceRef ?? null, basis: role },
      { key: 'process_demand', value: typedDemand.normalizedValue, unit: 'W', sourceRef: demand.sourceRef ?? null, basis: 'process_demand' }
    ],
    resultId
  });
}

/**
 * THERM-01.
 * modelDuty is Q = U*A*delta_T_lm.
 * documentedCapacity preserves a rated, calculated, or reported cooling slot and is never that model value.
 * thermalDifference is documented capacity minus documented demand when the context matches.
 */
export function evaluateHeatRemovalComparison(inputs = {}, contextId = 'unscoped') {
  const source = inputs && typeof inputs === 'object' ? inputs : {};
  if (hasNonFinite(source)) {
    const invalidModel = blocked(contextId, source, [MODEL_LIMITATION], 'invalid_inputs', ['NON_FINITE'], `s2-0-${FORMULA_ID}-model-${contextId}`);
    const invalidDifference = blocked(contextId, source, [DIFFERENCE_LIMITATION], 'invalid_inputs', ['NON_FINITE'], `s2-0-${FORMULA_ID}-difference-${contextId}`);
    return { modelDuty: invalidModel, documentedCapacity: null, thermalDifference: invalidDifference };
  }
  const modelDuty = evaluateModelDuty(source, contextId);
  const explicitCapacity = !isMissing(source.rated_duty)
    ? source.rated_duty
    : (!isMissing(source.calculated_duty) ? source.calculated_duty : null);
  let documentedCapacity = null;
  if (explicitCapacity) {
    const role = dutyRole(explicitCapacity);
    if (role === 'rated_duty' || role === 'calculated_duty') {
      const typed = normalizeTypedQuantity(explicitCapacity, { dimension: 'power', quantityKind: role });
      documentedCapacity = typed.ok ? evidenceRecord({ ...explicitCapacity, value: typed.normalizedValue, unit: 'W' }, role) : evidenceRecord(explicitCapacity, role);
    } else {
      documentedCapacity = evidenceRecord(explicitCapacity, role || 'untyped');
    }
  } else if (source.reported_cooling_duty && typeof source.reported_cooling_duty === 'object') {
    documentedCapacity = evidenceRecord(source.reported_cooling_duty, 'reported_cooling_duty');
  }
  const thermalDifference = evaluateThermalDifference(source, contextId, explicitCapacity);
  return { modelDuty, documentedCapacity, thermalDifference };
}

function coolingQuantity(measurement) {
  if (!measurement || !measurement.quantity) {
    return null;
  }
  return {
    value: measurement.quantity.value,
    unit: measurement.quantity.unit,
    basis: measurement.quantity.basis,
    valueKind: measurement.quantity.valueKind,
    sourceRef: measurement.quantity.sourceRef
  };
}

/**
 * Read one vessel or manufacturing slice without inventing U, area, LMTD, or process demand.
 * vessel_duty cooling stays reported evidence. It is not copied onto rated_duty.
 * Two cooling_duty rows without an explicit id block the difference and leave the model unselected.
 */
export function evaluateThermalEvidence(record, contextId = 'unscoped', selections = {}) {
  const resolvedContext = contextId || (record && record.id) || 'unscoped';
  const cooling = resolveMeasurementList(record && record.measurements, 'cooling_duty', resolvedContext, selections);
  const comparison = evaluateHeatRemovalComparison({
    overall_heat_transfer_coefficient: null,
    heat_transfer_area: null,
    delta_T_lm: null,
    process_demand: null,
    reported_cooling_duty: cooling.ambiguous ? null : coolingQuantity(cooling.measurement)
  }, resolvedContext);
  if (!cooling.ambiguous) {
    return comparison;
  }
  return {
    modelDuty: comparison.modelDuty,
    documentedCapacity: null,
    thermalDifference: blocked(
      resolvedContext,
      {},
      [DIFFERENCE_LIMITATION],
      'invalid_inputs',
      ambiguityCodes(cooling.candidateIds),
      `s2-0-${FORMULA_ID}-difference-${resolvedContext}`,
      [ambiguityLimitation('cooling_duty', cooling.candidateIds), 'vessel_duty is reported evidence. It is not coerced into rated_duty.']
    )
  };
}
