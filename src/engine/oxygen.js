// OXY-01, OXY-02, and OXY-03.
// OTR is kLa times the dissolved-oxygen deficit.
// OUR is specific uptake times biomass on one biomass basis.
// dCL/dt is OTR minus OUR only for a documented constant-volume interval.
// A reported OTR or off-gas OUR slot is evidence. It is not copied into value.
// Inputs are not modified.

import { OXYGEN_MOLAR_MASS_KG_PER_MOL, convertUsingMolarMass, normalizeQuantity } from '../domain/units.js';
import { ambiguityCodes, ambiguityLimitation, resolveMeasurementList } from './measurementSelection.js';

const SCHEMA_VERSION = '2.0.0';
const FORMULA_VERSION = '2.0.0';
const DATA_CLASS = 'synthetic_demo';

const OTR_LIMITATION = 'Calculated OTR is kLa times (C* - CL). A reported OTR evidence slot is a different number and is not copied into this result.';
const OUR_LIMITATION = 'OUR is specific oxygen uptake times biomass. An off-gas stand-in is evidence, not this product.';
const BALANCE_LIMITATION = 'dCL/dt equals OTR minus OUR only for a documented well-mixed, constant-volume interval with negligible net liquid exchange.';

const PERCENT_UNITS = new Set(['%', '%_air_saturation', '%air_saturation', 'percent']);
const MASS_RATE = 'kg/(m3*s)';
const MOLAR_RATE = 'mol/(m3*s)';

function fingerprintInputs(inputs) {
  const source = inputs && typeof inputs === 'object' ? inputs : {};
  const body = Object.keys(source).sort().map((key) => {
    const raw = source[key];
    if (raw && typeof raw === 'object' && !Array.isArray(raw) && Object.prototype.hasOwnProperty.call(raw, 'value')) {
      return { key, value: finiteOrToken(raw.value), unit: raw.unit ?? null };
    }
    if (raw && typeof raw === 'object' && !Array.isArray(raw) && Object.prototype.hasOwnProperty.call(raw, 'status')) {
      return { key, value: finiteOrToken(raw.value), unit: raw.canonicalUnit ?? null };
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
    const value = typeof raw.value === 'number' && Number.isFinite(raw.value) ? raw.value : null;
    return {
      key,
      value,
      unit: typeof raw.unit === 'string' ? raw.unit : (typeof raw.canonicalUnit === 'string' ? raw.canonicalUnit : null),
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

function originalRecords(inputs) {
  const source = inputs && typeof inputs === 'object' ? inputs : {};
  return Object.keys(source).sort().flatMap((key) => {
    const raw = source[key];
    if (typeof raw === 'boolean' || typeof raw === 'string' || Array.isArray(raw)) {
      return [];
    }
    if (raw && typeof raw === 'object' && raw.formulaId && raw.inputs) {
      return [toInputRecord(key, raw)];
    }
    return [toInputRecord(key, raw)];
  });
}

function envelope(formulaId, canonicalUnit, contextId, status, value, inputs, extras) {
  const original = originalRecords(inputs);
  const sourceRefs = [...new Set(original.map((item) => item.sourceRef).filter((item) => typeof item === 'string'))];
  return {
    schemaVersion: SCHEMA_VERSION,
    resultId: `s2-0-${formulaId}-${contextId}`,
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
    inputFingerprint: fingerprintInputs(inputs),
    dataClass: DATA_CLASS
  };
}

function normalizedRecord(key, typed, raw) {
  return {
    key,
    value: typed.normalizedValue,
    unit: typed.canonicalUnit,
    sourceRef: typed.sourceRef ?? (typeof raw.sourceRef === 'string' ? raw.sourceRef : null),
    basis: typeof raw.basis === 'string' ? raw.basis : null
  };
}

function stampOf(raw) {
  if (!raw || typeof raw !== 'object') {
    return { phase: null, timeWindow: null, timestamp: null };
  }
  return {
    phase: raw.phase ?? raw.processPhase ?? null,
    timeWindow: raw.timeWindow ?? raw.window ?? null,
    timestamp: raw.timestamp ?? null
  };
}

function stampConflict(stamps) {
  for (const key of ['phase', 'timeWindow', 'timestamp']) {
    const present = stamps.map((item) => item[key]).filter((item) => item !== null && item !== undefined);
    if (present.length === 0) {
      continue;
    }
    if (present.length !== stamps.length || new Set(present).size !== 1) {
      return key;
    }
  }
  return null;
}

function basisToken(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  if (typeof raw.basis === 'string') {
    return raw.basis;
  }
  if (typeof raw.biomassBasis === 'string') {
    return raw.biomassBasis;
  }
  return null;
}

function familyOfDimension(dimension) {
  if (dimension === 'mass_concentration' || dimension === 'mass_volumetric_rate' || dimension === 'specific_mass_rate') {
    return 'mass';
  }
  if (dimension === 'molar_concentration' || dimension === 'molar_rate' || dimension === 'specific_molar_rate') {
    return 'molar';
  }
  return dimension;
}

function isPercent(raw) {
  return Boolean(raw) && typeof raw.unit === 'string' && PERCENT_UNITS.has(raw.unit);
}

function percentFailure(raw) {
  const reference = raw && raw.saturationReference;
  if (!reference || reference.value === undefined || reference.value === null) {
    return { status: 'missing_inputs', code: 'PERCENT_SATURATION_WITHOUT_REFERENCE' };
  }
  if (reference.verified !== true || typeof reference.sourceRef !== 'string' || typeof raw.conversionBasis !== 'string') {
    return { status: 'incompatible_basis', code: 'PERCENT_SATURATION_UNVERIFIED' };
  }
  return null;
}

function blocked(formulaId, canonicalUnit, contextId, inputs, limitations, status, codes, assumptions) {
  return envelope(formulaId, canonicalUnit, contextId, status, null, inputs, {
    limitations,
    diagnosticCodes: codes,
    assumptions: assumptions || []
  });
}

/**
 * OXY-01. OTR = kLa * (C* - CL).
 * Mass and molar concentrations stay apart unless molarMassKgPerMol is the oxygen figure.
 * Percent saturation is not converted without a verified saturation reference.
 * reported_oxygen_transfer_rate is kept on the input list and is never the result value.
 */
export function evaluateOxygenTransferRate(inputs = {}, contextId = 'unscoped') {
  const source = inputs && typeof inputs === 'object' ? inputs : {};
  const klaRaw = source.volumetric_mass_transfer_coefficient;
  const starRaw = source.oxygen_saturation_concentration;
  const bulkRaw = source.dissolved_oxygen_concentration;
  const assumptions = ['Reported OTR evidence is not used as C*, CL, or the calculated rate.'];

  if (isPercent(bulkRaw) || isPercent(starRaw)) {
    const percentRaw = isPercent(bulkRaw) ? bulkRaw : starRaw;
    const failure = percentFailure(percentRaw);
    if (failure) {
      return blocked('oxygen_transfer_rate', null, contextId, source, [OTR_LIMITATION], failure.status, [failure.code], [
        'Percent dissolved oxygen is not converted to mg/L or mol/m3 without a verified saturation reference and conversion basis.'
      ]);
    }
  }

  const missing = [];
  if (isMissing(klaRaw)) {
    missing.push('MISSING_INPUT:volumetric_mass_transfer_coefficient');
  }
  if (isMissing(starRaw)) {
    missing.push('MISSING_INPUT:oxygen_saturation_concentration');
  }
  if (isMissing(bulkRaw)) {
    missing.push('MISSING_INPUT:dissolved_oxygen_concentration');
  }
  if (missing.length > 0) {
    return blocked('oxygen_transfer_rate', null, contextId, source, [OTR_LIMITATION], 'missing_inputs', missing, assumptions);
  }

  const contextProblem = stampConflict([stampOf(klaRaw), stampOf(starRaw), stampOf(bulkRaw)]);
  if (contextProblem) {
    return blocked('oxygen_transfer_rate', null, contextId, source, [OTR_LIMITATION], 'incompatible_basis', ['CONTEXT_MISMATCH'], [
      `kLa, C*, and CL do not share the same ${contextProblem}.`
    ]);
  }

  const kla = normalizeQuantity(klaRaw, { dimension: 'frequency' });
  if (!kla.ok) {
    return blocked('oxygen_transfer_rate', null, contextId, source, [OTR_LIMITATION], 'invalid_inputs', [kla.code], assumptions);
  }
  if (kla.normalizedValue < 0) {
    return blocked('oxygen_transfer_rate', null, contextId, source, [OTR_LIMITATION], 'invalid_inputs', ['INVALID_INPUT:volumetric_mass_transfer_coefficient'], assumptions);
  }

  const resolved = resolveConcentrationPair(starRaw, bulkRaw, source.molarMassKgPerMol);
  if (!resolved.ok) {
    return blocked('oxygen_transfer_rate', null, contextId, source, [OTR_LIMITATION], resolved.status, [resolved.code], assumptions.concat([resolved.message]));
  }

  const drivingForce = resolved.star - resolved.bulk;
  const value = kla.normalizedValue * drivingForce;
  if (!Number.isFinite(value)) {
    return blocked('oxygen_transfer_rate', resolved.canonicalUnit, contextId, source, [OTR_LIMITATION], 'invalid_inputs', ['NON_FINITE'], assumptions);
  }
  assumptions.push(drivingForce < 0
    ? 'CL is above C*, so the transfer rate is negative. Reverse transfer is not clipped to zero.'
    : 'Driving force is C* minus CL on one concentration basis. kLa was converted to 1/s once.');
  return envelope('oxygen_transfer_rate', resolved.canonicalUnit, contextId, 'calculated', value, source, {
    limitations: [OTR_LIMITATION],
    assumptions,
    normalized: [
      normalizedRecord('volumetric_mass_transfer_coefficient', kla, klaRaw),
      { key: 'oxygen_saturation_concentration', value: resolved.star, unit: resolved.concentrationUnit, sourceRef: starRaw.sourceRef ?? null, basis: basisToken(starRaw) },
      { key: 'dissolved_oxygen_concentration', value: resolved.bulk, unit: resolved.concentrationUnit, sourceRef: bulkRaw.sourceRef ?? null, basis: basisToken(bulkRaw) }
    ]
  });
}

function resolveConcentrationPair(starRaw, bulkRaw, molarMassKgPerMol) {
  const star = normalizeConcentration(starRaw);
  const bulk = normalizeConcentration(bulkRaw);
  if (!star.ok) {
    return { ok: false, status: 'invalid_inputs', code: star.code, message: star.message };
  }
  if (!bulk.ok) {
    return { ok: false, status: 'invalid_inputs', code: bulk.code, message: bulk.message };
  }
  const starBasis = basisToken(starRaw);
  const bulkBasis = basisToken(bulkRaw);
  const oxygenBases = new Set(['oxygen_mass', 'dissolved_oxygen']);
  if ((starBasis && !oxygenBases.has(starBasis)) || (bulkBasis && !oxygenBases.has(bulkBasis))) {
    return { ok: false, status: 'incompatible_basis', code: 'BASIS_MISMATCH', message: 'Dissolved oxygen must stay on an oxygen basis.' };
  }
  if (star.family === bulk.family) {
    const rateUnit = star.family === 'molar' ? MOLAR_RATE : MASS_RATE;
    const concentrationUnit = star.family === 'molar' ? 'mol/m3' : 'kg/m3';
    return { ok: true, star: star.normalizedValue, bulk: bulk.normalizedValue, canonicalUnit: rateUnit, concentrationUnit };
  }
  if (molarMassKgPerMol === undefined || molarMassKgPerMol === null) {
    return {
      ok: false,
      status: 'incompatible_basis',
      code: 'MOLAR_MASS_REQUIRED',
      message: 'Mass and molar dissolved oxygen are not mixed unless molarMassKgPerMol is the oxygen figure 0.0319988 kg/mol.'
    };
  }
  if (molarMassKgPerMol !== OXYGEN_MOLAR_MASS_KG_PER_MOL) {
    return { ok: false, status: 'invalid_inputs', code: 'INVALID_MOLAR_MASS', message: 'Only the explicit oxygen molar mass 0.0319988 kg/mol may convert these concentrations.' };
  }
  const starMolar = toMolar(starRaw, star);
  const bulkMolar = toMolar(bulkRaw, bulk);
  if (!starMolar.ok || !bulkMolar.ok) {
    const failed = starMolar.ok ? bulkMolar : starMolar;
    return { ok: false, status: 'incompatible_basis', code: failed.code || 'BASIS_MISMATCH', message: failed.message };
  }
  return { ok: true, star: starMolar.normalizedValue, bulk: bulkMolar.normalizedValue, canonicalUnit: MOLAR_RATE, concentrationUnit: 'mol/m3' };
}

function normalizeConcentration(raw) {
  if (isPercent(raw)) {
    const reference = raw.saturationReference;
    const scaled = {
      value: reference.value * (raw.value / 100),
      unit: reference.unit,
      basis: raw.basis || 'oxygen_mass',
      quantityKind: 'oxygen_mass',
      sourceRef: reference.sourceRef
    };
    return normalizeConcentration(scaled);
  }
  const mass = normalizeQuantity(raw, { dimension: 'mass_concentration' });
  if (mass.ok) {
    return { ...mass, family: 'mass' };
  }
  const molar = normalizeQuantity(raw, { dimension: 'molar_concentration' });
  if (molar.ok) {
    return { ...molar, family: 'molar' };
  }
  return mass;
}

function toMolar(raw, typed) {
  if (typed.family === 'molar') {
    return typed;
  }
  return convertUsingMolarMass({
    value: raw.value,
    unit: raw.unit,
    basis: 'oxygen_mass',
    quantityKind: 'oxygen_mass',
    sourceRef: raw.sourceRef
  }, {
    direction: 'mass_to_molar',
    molarMassKgPerMol: OXYGEN_MOLAR_MASS_KG_PER_MOL
  });
}

function biomassRole(raw) {
  const token = basisToken(raw);
  if (token === 'biomass_dry_mass' || token === 'biomass_wet_mass') {
    return token;
  }
  return null;
}

/**
 * OXY-02. OUR = qO2 * X, reported as a positive consumption rate.
 * Dry and wet biomass are not interchangeable.
 * reported_oxygen_uptake_rate, including an offgas_standin slot, is not the result.
 */
export function evaluateOxygenUptakeRate(inputs = {}, contextId = 'unscoped') {
  const source = inputs && typeof inputs === 'object' ? inputs : {};
  const uptakeRaw = source.specific_oxygen_uptake_rate;
  const biomassRaw = source.biomass_concentration;
  const assumptions = ['Reported OUR evidence, including an off-gas stand-in, is not multiplied into this result.'];
  const missing = [];
  if (isMissing(uptakeRaw)) {
    missing.push('MISSING_INPUT:specific_oxygen_uptake_rate');
  }
  if (isMissing(biomassRaw)) {
    missing.push('MISSING_INPUT:biomass_concentration');
  }
  if (missing.length > 0) {
    return blocked('oxygen_uptake_rate', null, contextId, source, [OUR_LIMITATION], 'missing_inputs', missing, assumptions);
  }
  const contextProblem = stampConflict([stampOf(uptakeRaw), stampOf(biomassRaw)]);
  if (contextProblem) {
    return blocked('oxygen_uptake_rate', null, contextId, source, [OUR_LIMITATION], 'incompatible_basis', ['CONTEXT_MISMATCH'], [
      `Specific uptake and biomass do not share the same ${contextProblem}.`
    ]);
  }
  const uptakeBasis = biomassRole(uptakeRaw);
  const biomassBasis = biomassRole(biomassRaw);
  if (!uptakeBasis || !biomassBasis) {
    return blocked('oxygen_uptake_rate', null, contextId, source, [OUR_LIMITATION], 'incompatible_basis', ['BASIS_REQUIRED'], [
      'Specific uptake and biomass each need biomass_dry_mass or biomass_wet_mass.'
    ]);
  }
  if (uptakeBasis !== biomassBasis) {
    return blocked('oxygen_uptake_rate', null, contextId, source, [OUR_LIMITATION], 'incompatible_basis', ['BASIS_MISMATCH'], [
      `${uptakeBasis} cannot be combined with ${biomassBasis}.`
    ]);
  }
  if (typeof uptakeRaw.value === 'number' && uptakeRaw.value < 0 && typeof uptakeRaw.signConvention !== 'string') {
    return blocked('oxygen_uptake_rate', null, contextId, source, [OUR_LIMITATION], 'incompatible_basis', ['SIGN_CONVENTION'], [
      'A negative specific uptake needs an explicit sign convention. Positive values mean oxygen consumption.'
    ]);
  }
  const uptake = normalizeQuantity(uptakeRaw, { dimension: 'specific_mass_rate' });
  const biomass = normalizeQuantity(biomassRaw, { dimension: 'mass_concentration' });
  if (!uptake.ok || !biomass.ok) {
    const failed = uptake.ok ? biomass : uptake;
    return blocked('oxygen_uptake_rate', null, contextId, source, [OUR_LIMITATION], 'invalid_inputs', [failed.code], assumptions);
  }
  if (biomass.normalizedValue < 0) {
    return blocked('oxygen_uptake_rate', null, contextId, source, [OUR_LIMITATION], 'invalid_inputs', ['INVALID_INPUT:biomass_concentration'], assumptions);
  }
  let uptakeValue = uptake.normalizedValue;
  if (uptakeRaw.signConvention === 'negative_means_uptake') {
    uptakeValue = -uptakeValue;
    assumptions.push('The supplied sign convention negative_means_uptake was applied so the result stays a positive consumption rate.');
  }
  const value = uptakeValue * biomass.normalizedValue;
  if (!Number.isFinite(value)) {
    return blocked('oxygen_uptake_rate', MASS_RATE, contextId, source, [OUR_LIMITATION], 'invalid_inputs', ['NON_FINITE'], assumptions);
  }
  assumptions.push(`Biomass basis is ${uptakeBasis}. The product uses the positive consumption convention.`);
  return envelope('oxygen_uptake_rate', MASS_RATE, contextId, 'calculated', value, source, {
    limitations: [OUR_LIMITATION],
    assumptions,
    normalized: [
      normalizedRecord('specific_oxygen_uptake_rate', { ...uptake, normalizedValue: uptakeValue }, uptakeRaw),
      normalizedRecord('biomass_concentration', biomass, biomassRaw)
    ]
  });
}

function readRate(raw) {
  if (!raw || typeof raw !== 'object') {
    return { blocked: { status: 'missing_inputs', resultId: null, diagnosticCodes: ['MISSING_INPUT:rate'], formulaId: null } };
  }
  if (raw.formulaId && raw.status) {
    if (raw.status !== 'calculated' && raw.status !== 'calculated_with_assumptions') {
      return { blocked: raw };
    }
    if (typeof raw.value !== 'number' || !Number.isFinite(raw.value)) {
      return { blocked: { ...raw, status: 'invalid_inputs', diagnosticCodes: ['NON_FINITE'] } };
    }
    return {
      ok: true,
      value: raw.value,
      unit: raw.canonicalUnit,
      resultId: raw.resultId,
      status: raw.status
    };
  }
  const typed = normalizeQuantity(raw);
  if (!typed.ok) {
    return { blocked: { status: 'invalid_inputs', resultId: null, diagnosticCodes: [typed.code], formulaId: null } };
  }
  if (typed.dimension !== 'mass_volumetric_rate' && typed.dimension !== 'molar_rate') {
    return { blocked: { status: 'invalid_inputs', resultId: null, diagnosticCodes: ['DIMENSION_MISMATCH'], formulaId: null } };
  }
  return { ok: true, value: typed.normalizedValue, unit: typed.canonicalUnit, resultId: null, status: 'calculated' };
}

function statusRank(status) {
  return ['incompatible_basis', 'invalid_inputs', 'missing_inputs', 'not_applicable'].indexOf(status);
}

/**
 * OXY-03. dCL/dt = OTR - OUR when the constant-volume assumptions are documented.
 * Upstream result ids and blocked statuses are kept.
 * Peak versus average windows are rejected and no numeric margin is produced.
 * Fed-batch without exchange terms blocks the derivative and returns OTR - OUR separately.
 */
export function evaluateDissolvedOxygenBalance(inputs = {}, contextId = 'unscoped') {
  const source = inputs && typeof inputs === 'object' ? inputs : {};
  const otr = readRate(source.oxygen_transfer_rate);
  const our = readRate(source.oxygen_uptake_rate);
  if (!otr.ok || !our.ok) {
    const blockedRates = [otr, our].filter((item) => item.blocked);
    const statuses = blockedRates.map((item) => item.blocked.status || 'missing_inputs');
    const status = statuses.slice().sort((left, right) => statusRank(left) - statusRank(right))[0] || 'missing_inputs';
    const diagnosticCodes = blockedRates.flatMap((item) => [
      `UPSTREAM:${item.blocked.resultId || 'unknown'}:${item.blocked.status || 'missing_inputs'}`,
      ...(item.blocked.diagnosticCodes || [])
    ]);
    return {
      derivative: blocked('dissolved_oxygen_balance', null, contextId, source, [BALANCE_LIMITATION], status, diagnosticCodes, [
        'OXY-03 does not subtract rates until both OXY-01 and OXY-02 are calculated.'
      ]),
      arithmeticComparison: null
    };
  }
  if (otr.unit !== our.unit) {
    return {
      derivative: blocked('dissolved_oxygen_balance', null, contextId, source, [BALANCE_LIMITATION], 'incompatible_basis', ['BASIS_MISMATCH'], [
        'OTR and OUR are not on the same rate basis.'
      ]),
      arithmeticComparison: null
    };
  }
  const otrWindow = source.otrWindow ?? source.oxygen_transfer_rate.timeWindow ?? source.oxygen_transfer_rate.window ?? null;
  const ourWindow = source.ourWindow ?? source.oxygen_uptake_rate.timeWindow ?? source.oxygen_uptake_rate.window ?? null;
  if (otrWindow !== null && ourWindow !== null && otrWindow !== ourWindow) {
    return {
      derivative: blocked('dissolved_oxygen_balance', otr.unit, contextId, source, [BALANCE_LIMITATION], 'incompatible_basis', ['WINDOW_MISMATCH'], [
        `${otrWindow} OUR or OTR cannot be subtracted from ${ourWindow}. No numeric margin is reported.`
      ]),
      arithmeticComparison: null
    };
  }
  if ((otrWindow === null) !== (ourWindow === null)) {
    return {
      derivative: blocked('dissolved_oxygen_balance', otr.unit, contextId, source, [BALANCE_LIMITATION], 'incompatible_basis', ['WINDOW_MISMATCH'], [
        'One rate names an averaging window and the other does not.'
      ]),
      arithmeticComparison: null
    };
  }
  const difference = otr.value - our.value;
  const arithmeticComparison = {
    label: 'OTR - OUR',
    value: difference,
    canonicalUnit: otr.unit,
    role: 'signed_arithmetic_difference',
    upstreamResultIds: [otr.resultId, our.resultId].filter((item) => typeof item === 'string')
  };
  const constantVolume = source.wellMixed === true
    && source.constantVolume === true
    && source.negligibleNetLiquidExchange === true
    && source.volumeRegime !== 'fed_batch';
  if (constantVolume) {
    const assumptions = [
      'Well mixed.',
      'Constant volume.',
      'Negligible net liquid exchange.',
      `Upstream results: ${otr.resultId || 'quantity'} and ${our.resultId || 'quantity'}.`
    ];
    return {
      derivative: envelope('dissolved_oxygen_balance', otr.unit, contextId, 'calculated_with_assumptions', difference, source, {
        limitations: [BALANCE_LIMITATION],
        assumptions,
        diagnosticCodes: [otr.resultId, our.resultId].filter((item) => typeof item === 'string').map((item) => `UPSTREAM:${item}`)
      }),
      arithmeticComparison
    };
  }
  if (source.volumeRegime === 'fed_batch' || source.constantVolume === false) {
    return {
      derivative: blocked('dissolved_oxygen_balance', otr.unit, contextId, source, [BALANCE_LIMITATION], 'incompatible_basis', ['VARIABLE_VOLUME_WITHOUT_EXCHANGE', 'MISSING_INPUT:net_liquid_exchange'], [
        'Variable volume without a net exchange term blocks dCL/dt. OTR - OUR is only a signed arithmetic comparison.'
      ]),
      arithmeticComparison
    };
  }
  return {
    derivative: blocked('dissolved_oxygen_balance', otr.unit, contextId, source, [BALANCE_LIMITATION], 'missing_inputs', ['MISSING_INPUT:constant_volume_assumption'], [
      'The simplified derivative needs documented well-mixed, constant-volume, and negligible-exchange assumptions.'
    ]),
    arithmeticComparison: null
  };
}

function quantityFromMeasurement(measurement) {
  const quantity = measurement && measurement.quantity ? measurement.quantity : {};
  return {
    value: quantity.value,
    unit: quantity.unit,
    basis: quantity.basis,
    quantityKind: measurement.quantityKind,
    sourceRef: quantity.sourceRef,
    valueKind: quantity.valueKind,
    qualityStatus: quantity.qualityStatus
  };
}

const OXYGEN_TRANSFER_KINDS = [
  'volumetric_mass_transfer_coefficient',
  'oxygen_saturation_concentration',
  'dissolved_oxygen_concentration',
  'oxygen_transfer_rate'
];

const OXYGEN_UPTAKE_KINDS = [
  'specific_oxygen_uptake_rate',
  'biomass_concentration',
  'oxygen_uptake_rate'
];

function resolvedQuantity(measurements, kind, contextId, selections) {
  const resolved = resolveMeasurementList(measurements, kind, contextId, selections);
  return {
    kind,
    ...resolved,
    quantity: resolved.measurement ? quantityFromMeasurement(resolved.measurement) : null
  };
}

function ambiguousOxygenResult(formulaId, contextId, limitation, hits) {
  const candidateIds = hits.flatMap((hit) => hit.candidateIds);
  return blocked(formulaId, null, contextId, {}, [limitation], 'invalid_inputs', ambiguityCodes(candidateIds), [
    ...hits.map((hit) => ambiguityLimitation(hit.kind, hit.candidateIds))
  ]);
}

/**
 * Evaluate OXY-01, OXY-02, and OXY-03 from one measurement list.
 * Duplicate kinds stay unresolved unless evaluationSelections names one measurement id.
 * A reported slot stays beside the formula and is not copied into the result value.
 */
export function evaluateOxygenEvidence(measurements, contextId = 'unscoped', selections = {}) {
  const transferHits = OXYGEN_TRANSFER_KINDS.map((kind) => resolvedQuantity(measurements, kind, contextId, selections));
  const uptakeHits = OXYGEN_UPTAKE_KINDS.map((kind) => resolvedQuantity(measurements, kind, contextId, selections));
  const ambiguousTransfer = transferHits.filter((hit) => hit.ambiguous);
  const ambiguousUptake = uptakeHits.filter((hit) => hit.ambiguous);
  const quantityFor = (hits, kind) => {
    const hit = hits.find((item) => item.kind === kind);
    return hit ? hit.quantity : null;
  };
  const oxygenTransferRate = ambiguousTransfer.length > 0
    ? ambiguousOxygenResult('oxygen_transfer_rate', contextId, OTR_LIMITATION, ambiguousTransfer)
    : evaluateOxygenTransferRate({
      volumetric_mass_transfer_coefficient: quantityFor(transferHits, 'volumetric_mass_transfer_coefficient'),
      oxygen_saturation_concentration: quantityFor(transferHits, 'oxygen_saturation_concentration'),
      dissolved_oxygen_concentration: quantityFor(transferHits, 'dissolved_oxygen_concentration'),
      reported_oxygen_transfer_rate: quantityFor(transferHits, 'oxygen_transfer_rate')
    }, contextId);
  const oxygenUptakeRate = ambiguousUptake.length > 0
    ? ambiguousOxygenResult('oxygen_uptake_rate', contextId, OUR_LIMITATION, ambiguousUptake)
    : evaluateOxygenUptakeRate({
      specific_oxygen_uptake_rate: quantityFor(uptakeHits, 'specific_oxygen_uptake_rate'),
      biomass_concentration: quantityFor(uptakeHits, 'biomass_concentration'),
      reported_oxygen_uptake_rate: quantityFor(uptakeHits, 'oxygen_uptake_rate')
    }, contextId);
  const balance = evaluateDissolvedOxygenBalance({
    oxygen_transfer_rate: oxygenTransferRate,
    oxygen_uptake_rate: oxygenUptakeRate
  }, contextId);
  return {
    oxygenTransferRate,
    oxygenUptakeRate,
    dissolvedOxygenBalance: balance.derivative,
    arithmeticComparison: balance.arithmeticComparison,
    reportedOxygenTransferRate: quantityFor(transferHits, 'oxygen_transfer_rate'),
    reportedOxygenUptakeRate: quantityFor(uptakeHits, 'oxygen_uptake_rate')
  };
}
