// Formula registry.
// MECH-01 and MECH-02 evaluate in mechanical.js.
// OXY-01, OXY-02, and OXY-03 evaluate in oxygen.js.
// BIO-01, BIO-02, and BIO-03 evaluate in performance.js.
// THERM-01 evaluates in thermal.js.

import { createHash } from 'node:crypto';

import { evaluateImpellerTipSpeed, evaluateSpecificPowerInput } from './mechanical.js';
import {
  evaluateBatchVariability,
  evaluateFermentationYield,
  evaluateVolumetricProductivity
} from './performance.js';
import {
  evaluateDissolvedOxygenBalance,
  evaluateOxygenTransferRate,
  evaluateOxygenUptakeRate
} from './oxygen.js';
import { evaluateHeatRemovalComparison } from './thermal.js';

export const ENGINE_SCHEMA_VERSION = '2.0.0';
export const FORMULA_VERSION = '2.0.0';

const DEFERRED_LIMITATION = 'S2.0 registers this formula and does not evaluate it. Unit normalization is deferred.';

export const FORMULAS = [
  {
    formulaId: 'specific_power_input',
    formulaVersion: FORMULA_VERSION,
    canonicalUnit: 'W/m3',
    adoption: 'adopted',
    evaluation: 'implemented',
    requiredInputKeys: ['impeller_power', 'working_volume'],
    // The ungassed estimate is a different path. It is not selected here.
    estimateInputKeys: ['power_number', 'fluid_density', 'rotational_speed', 'impeller_diameter'],
    dependsOnFormulaIds: []
  },
  {
    formulaId: 'impeller_tip_speed',
    formulaVersion: FORMULA_VERSION,
    canonicalUnit: 'm/s',
    adoption: 'adopted',
    evaluation: 'implemented',
    // rotational_speed is normalized to 1/s once inside the evaluator.
    requiredInputKeys: ['rotational_speed', 'impeller_diameter'],
    estimateInputKeys: [],
    dependsOnFormulaIds: []
  },
  {
    formulaId: 'volumetric_mass_transfer_coefficient',
    formulaVersion: FORMULA_VERSION,
    canonicalUnit: '1/s',
    adoption: 'not_adopted',
    evaluation: 'deferred',
    requiredInputKeys: [],
    estimateInputKeys: [],
    dependsOnFormulaIds: []
  },
  {
    formulaId: 'oxygen_transfer_rate',
    formulaVersion: FORMULA_VERSION,
    canonicalUnit: 'mol/m3/s',
    adoption: 'adopted',
    evaluation: 'implemented',
    requiredInputKeys: [
      'volumetric_mass_transfer_coefficient',
      'oxygen_saturation_concentration',
      'dissolved_oxygen_concentration'
    ],
    estimateInputKeys: [],
    // A declared kLa is an input key, not a result copied from another formula.
    dependsOnFormulaIds: []
  },
  {
    formulaId: 'oxygen_uptake_rate',
    formulaVersion: FORMULA_VERSION,
    canonicalUnit: 'mol/m3/s',
    adoption: 'adopted',
    evaluation: 'implemented',
    // OXY-02 is qO2 times biomass. An off-gas stand-in is evidence, not this product.
    requiredInputKeys: ['specific_oxygen_uptake_rate', 'biomass_concentration'],
    estimateInputKeys: [],
    dependsOnFormulaIds: []
  },
  {
    formulaId: 'volumetric_productivity',
    formulaVersion: FORMULA_VERSION,
    canonicalUnit: 'U/mL/h',
    adoption: 'adopted',
    evaluation: 'implemented',
    requiredInputKeys: ['initial_activity', 'final_activity', 'delta_t'],
    estimateInputKeys: [],
    dependsOnFormulaIds: []
  },
  {
    formulaId: 'fermentation_yield',
    formulaVersion: FORMULA_VERSION,
    canonicalUnit: 'U/g',
    adoption: 'adopted',
    evaluation: 'implemented',
    requiredInputKeys: ['activity_numerator', 'substrate_consumed'],
    estimateInputKeys: [],
    dependsOnFormulaIds: []
  },
  {
    formulaId: 'batch_variability',
    formulaVersion: FORMULA_VERSION,
    canonicalUnit: '1',
    adoption: 'adopted',
    evaluation: 'implemented',
    requiredInputKeys: ['cohort'],
    estimateInputKeys: [],
    dependsOnFormulaIds: []
  },
  {
    formulaId: 'heat_removal_comparison',
    formulaVersion: FORMULA_VERSION,
    canonicalUnit: 'W',
    adoption: 'adopted',
    evaluation: 'implemented',
    requiredInputKeys: ['overall_heat_transfer_coefficient', 'heat_transfer_area', 'delta_T_lm'],
    estimateInputKeys: [],
    dependsOnFormulaIds: []
  }
];

const BY_ID = new Map(FORMULAS.map((entry) => [entry.formulaId, entry]));

export function listFormulas() {
  return FORMULAS.map((entry) => structuredClone(entry));
}

export function getFormula(formulaId) {
  const entry = BY_ID.get(formulaId);
  return entry ? structuredClone(entry) : null;
}

function canonicalize(value) {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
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

/**
 * SHA-256 of one result's identity and the normalized inputs that produced it.
 * The digest is 64 hex characters. It is not the report-level selection fingerprint.
 */
export function fingerprintResult(parts) {
  const normalizedInputs = Array.isArray(parts.normalizedInputs)
    ? parts.normalizedInputs.map((item) => (item && typeof item === 'object' ? { ...item } : item))
    : [];
  normalizedInputs.sort((left, right) => String(left && left.key).localeCompare(String(right && right.key)));
  const sourceRefs = Array.isArray(parts.sourceRefs)
    ? parts.sourceRefs.filter((item) => typeof item === 'string').sort()
    : [];
  const body = canonicalize({
    formulaId: parts.formulaId,
    formulaVersion: parts.formulaVersion,
    contextId: parts.contextId,
    normalizedInputs,
    sourceRefs
  });
  return createHash('sha256').update(JSON.stringify(body)).digest('hex');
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

function readRawValue(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw) && Object.prototype.hasOwnProperty.call(raw, 'value')) {
    return raw.value;
  }
  return raw;
}

function isMissing(raw) {
  if (raw === undefined || raw === null) {
    return true;
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return raw.value === undefined || raw.value === null;
  }
  return false;
}

function isInvalidMagnitude(raw) {
  const value = readRawValue(raw);
  // Identifiers such as population_id are strings. Only numeric magnitudes are checked.
  if (Array.isArray(value)) {
    return value.some((item) => typeof item !== 'number' || !Number.isFinite(item) || item < 0);
  }
  if (typeof value !== 'number') {
    return false;
  }
  return !Number.isFinite(value) || value < 0;
}

function buildResult(entry, contextId, status, diagnosticCodes, inputs) {
  const source = inputs && typeof inputs === 'object' ? inputs : {};
  const original = Object.keys(source).sort().map((key) => toInputRecord(key, source[key]));
  const sourceRefs = original.map((item) => item.sourceRef).filter((item) => typeof item === 'string');
  return {
    schemaVersion: ENGINE_SCHEMA_VERSION,
    resultId: `s2-0-${entry ? entry.formulaId : 'unknown'}-${contextId}`,
    formulaId: entry ? entry.formulaId : 'specific_power_input',
    formulaVersion: FORMULA_VERSION,
    contextId,
    status,
    value: null,
    canonicalUnit: entry ? entry.canonicalUnit : null,
    inputs: {
      original,
      normalized: []
    },
    sourceRefs,
    assumptions: [],
    limitations: [DEFERRED_LIMITATION],
    uncertainty: null,
    diagnosticCodes,
    inputFingerprint: fingerprintResult({
      formulaId: entry ? entry.formulaId : 'unknown',
      formulaVersion: FORMULA_VERSION,
      contextId,
      normalizedInputs: [],
      sourceRefs
    }),
    dataClass: 'synthetic_demo'
  };
}

/**
 * Inspect one formula request.
 * Missing required keys produce missing_inputs.
 * Non-finite or negative supplied magnitudes produce invalid_inputs.
 * Mechanical, oxygen, biological, and thermal formulas delegate to their evaluators.
 * dissolved_oxygen_balance is OXY-03 and is not one of the nine S1 calculation ids.
 * A complete request for any other adopted formula still returns not_applicable.
 * An unknown id, and the unadopted kLa formula, return not_applicable.
 * The inputs object is not modified.
 */
export function inspectFormula(formulaId, inputs = {}, contextId = 'unscoped') {
  const source = inputs && typeof inputs === 'object' ? inputs : {};
  if (formulaId === 'dissolved_oxygen_balance') {
    return evaluateDissolvedOxygenBalance(source, contextId).derivative;
  }
  const entry = BY_ID.get(formulaId);
  if (!entry) {
    const unknown = {
      ...buildResult(null, contextId, 'not_applicable', ['UNKNOWN_FORMULA'], source),
      formulaId: String(formulaId),
      resultId: `s2-0-unknown-${contextId}`,
      canonicalUnit: null
    };
    unknown.inputFingerprint = fingerprintResult({
      formulaId: unknown.formulaId,
      formulaVersion: unknown.formulaVersion,
      contextId: unknown.contextId,
      normalizedInputs: unknown.inputs.normalized,
      sourceRefs: unknown.sourceRefs
    });
    return unknown;
  }
  if (entry.adoption === 'not_adopted') {
    return buildResult(entry, contextId, 'not_applicable', ['FORMULA_NOT_ADOPTED'], source);
  }
  if (entry.formulaId === 'specific_power_input') {
    return evaluateSpecificPowerInput(source, contextId);
  }
  if (entry.formulaId === 'impeller_tip_speed') {
    return evaluateImpellerTipSpeed(source, contextId);
  }
  if (entry.formulaId === 'oxygen_transfer_rate') {
    return evaluateOxygenTransferRate(source, contextId);
  }
  if (entry.formulaId === 'oxygen_uptake_rate') {
    return evaluateOxygenUptakeRate(source, contextId);
  }
  if (entry.formulaId === 'volumetric_productivity') {
    const productivity = evaluateVolumetricProductivity(source, contextId);
    if (source.requestedOutput === 'g/L' || source.requestedOutput === 'g/L/h') {
      return productivity.massConversion;
    }
    return productivity.concentrationChangeRate;
  }
  if (entry.formulaId === 'fermentation_yield') {
    return evaluateFermentationYield(source, contextId);
  }
  if (entry.formulaId === 'batch_variability') {
    return evaluateBatchVariability(source, contextId).result;
  }
  if (entry.formulaId === 'heat_removal_comparison') {
    const thermal = evaluateHeatRemovalComparison(source, contextId);
    const modelRequested = ['overall_heat_transfer_coefficient', 'heat_transfer_area', 'delta_T_lm', 'delta_T_1', 'delta_T_2']
      .some((key) => source[key] !== undefined && source[key] !== null);
    return modelRequested ? thermal.modelDuty : thermal.thermalDifference;
  }

  const missing = entry.requiredInputKeys.filter((key) => isMissing(source[key]));
  const invalid = entry.requiredInputKeys.filter((key) => !isMissing(source[key]) && isInvalidMagnitude(source[key]));
  if (invalid.length > 0) {
    return buildResult(
      entry,
      contextId,
      'invalid_inputs',
      invalid.map((key) => `INVALID_INPUT:${key}`),
      source
    );
  }
  if (missing.length > 0) {
    return buildResult(
      entry,
      contextId,
      'missing_inputs',
      missing.map((key) => `MISSING_INPUT:${key}`),
      source
    );
  }
  return buildResult(entry, contextId, 'not_applicable', ['FORMULA_EVALUATION_DEFERRED'], source);
}
