// Cross-scale comparison.
// A numeric delta is returned only after parameter, assay, basis, and context agree.
// The nominal nameplate quotient is a label. It is not the working-volume comparison.
// Inputs are not modified.

import { normalizeQuantity } from '../domain/units.js';
import { evaluateVesselMechanics } from './mechanical.js';

const RATIO_BLOCKED_DIMENSIONS = new Set(['temperature_absolute']);

const SAME_BASIS_GROUP = [
  ['shaft_power', 'impeller_power', 'ungassed_power'],
  ['rated_electrical_power', 'nameplate_power']
];

const CONTEXT_KEYS = ['phase', 'processPhase', 'timeWindow', 'window', 'timestamp'];

function text(value) {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function isMissing(quantity) {
  if (quantity === undefined || quantity === null) {
    return true;
  }
  if (quantity.valueKind === 'absent') {
    return true;
  }
  return quantity.value === undefined || quantity.value === null;
}

function basesCompatible(sourceBasis, targetBasis) {
  if (sourceBasis === targetBasis) {
    return true;
  }
  if (!sourceBasis || !targetBasis) {
    return false;
  }
  return SAME_BASIS_GROUP.some((group) => group.includes(sourceBasis) && group.includes(targetBasis));
}

function contextProblem(source, target) {
  for (const key of CONTEXT_KEYS) {
    const left = text(source[key]);
    const right = text(target[key]);
    if (left === null && right === null) {
      continue;
    }
    if (left === null || right === null || left !== right) {
      return `CONTEXT_MISMATCH:${key}`;
    }
  }
  return null;
}

function emptyComparison(status, codes, extra = {}) {
  return {
    status,
    delta: null,
    ratio: null,
    relativeChangePct: null,
    ratioStatus: 'not_applicable',
    ratioReason: extra.ratioReason || null,
    canonicalUnit: null,
    dimension: null,
    diagnosticCodes: codes,
    source: extra.source || null,
    target: extra.target || null,
    assumptions: extra.assumptions || []
  };
}

function sideView(quantity, typed) {
  if (!quantity) {
    return null;
  }
  return {
    value: typeof quantity.value === 'number' ? quantity.value : null,
    unit: quantity.unit || null,
    normalizedValue: typed && typed.ok ? typed.normalizedValue : null,
    canonicalUnit: typed && typed.ok ? typed.canonicalUnit : null,
    quantityKind: quantity.quantityKind || null,
    basis: quantity.basis || null,
    sourceRef: quantity.sourceRef || null
  };
}

/**
 * Compare one source quantity with one target quantity.
 * Incompatible assay or basis returns no delta, ratio, or relative change.
 */
export function compareQuantities(source, target) {
  if (isMissing(source) || isMissing(target)) {
    const absent = [source, target].some((item) => item && item.valueKind === 'absent');
    return emptyComparison('missing_inputs', [
      'MISSING_INPUT:comparison_quantity',
      ...(absent ? ['NULL_IS_NOT_ZERO'] : [])
    ], {
      source: sideView(source, null),
      target: sideView(target, null),
      assumptions: ['A null evidence slot is absence. It is not compared as zero.']
    });
  }
  const assayCross = (source.unit === 'U/mL' && target.unit === 'g/L')
    || (source.unit === 'g/L' && target.unit === 'U/mL');
  if (assayCross) {
    return emptyComparison('incompatible_basis', ['ASSAY_CONVERSION_BLOCKED'], {
      source: sideView(source, null),
      target: sideView(target, null),
      assumptions: ['U/mL and g/L are not the same assay. No numerical delta is calculated.']
    });
  }
  const sourceKind = text(source.quantityKind);
  const targetKind = text(target.quantityKind);
  if (sourceKind && targetKind && sourceKind !== targetKind) {
    return emptyComparison('incompatible_basis', ['PARAMETER_MISMATCH'], {
      source: sideView(source, null),
      target: sideView(target, null),
      assumptions: ['Parameter identity differs, so no delta is calculated.']
    });
  }
  const sourceParameter = text(source.parameterId);
  const targetParameter = text(target.parameterId);
  if (sourceParameter && targetParameter && sourceParameter !== targetParameter) {
    return emptyComparison('incompatible_basis', ['PARAMETER_MISMATCH'], {
      source: sideView(source, null),
      target: sideView(target, null)
    });
  }
  const sourceBasis = text(source.basis) || sourceKind;
  const targetBasis = text(target.basis) || targetKind;
  if (!basesCompatible(sourceBasis, targetBasis)) {
    const assay = (sourceBasis === 'enzyme_activity' && targetBasis === 'protein_mass_concentration')
      || (sourceBasis === 'protein_mass_concentration' && targetBasis === 'enzyme_activity')
      || source.unit === 'U/mL' && target.unit === 'g/L'
      || source.unit === 'g/L' && target.unit === 'U/mL';
    return emptyComparison('incompatible_basis', [assay ? 'ASSAY_CONVERSION_BLOCKED' : 'BASIS_MISMATCH'], {
      source: sideView(source, null),
      target: sideView(target, null),
      assumptions: ['Basis or assay differs. No numerical delta is calculated.']
    });
  }
  const context = contextProblem(source, target);
  if (context) {
    return emptyComparison('incompatible_basis', [context], {
      source: sideView(source, null),
      target: sideView(target, null),
      assumptions: ['Phase or time context differs, so the values are not one comparison.']
    });
  }

  const sourceTyped = normalizeQuantity(source);
  const targetTyped = normalizeQuantity(target);
  if (!sourceTyped.ok && !targetTyped.ok && sourceTyped.code === 'UNKNOWN_UNIT' && targetTyped.code === 'UNKNOWN_UNIT' && source.unit === target.unit) {
    return recordedUnitComparison(source, target);
  }
  if (!sourceTyped.ok || !targetTyped.ok) {
    const failed = sourceTyped.ok ? targetTyped : sourceTyped;
    return emptyComparison('invalid_inputs', [failed.code], {
      source: sideView(source, sourceTyped.ok ? sourceTyped : null),
      target: sideView(target, targetTyped.ok ? targetTyped : null)
    });
  }
  if (sourceTyped.dimension !== targetTyped.dimension) {
    const assay = sourceTyped.dimension === 'enzyme_activity_concentration' || targetTyped.dimension === 'enzyme_activity_concentration';
    return emptyComparison('incompatible_basis', [assay ? 'ASSAY_CONVERSION_BLOCKED' : 'DIMENSION_MISMATCH'], {
      source: sideView(source, null),
      target: sideView(target, null),
      assumptions: ['Dimensions differ. Activity in U/mL is not subtracted from a mass concentration.']
    });
  }
  return numericComparison(source, target, sourceTyped, targetTyped, []);
}

function recordedUnitComparison(source, target) {
  const assumptions = ['Both sides use the same recorded unit outside the S2.1 whitelist. No canonical conversion was applied.'];
  const fake = {
    ok: true,
    normalizedValue: null,
    canonicalUnit: null,
    dimension: null
  };
  const delta = target.value - source.value;
  const ratioBlocked = source.value === 0 || source.value < 0 || target.value < 0;
  return {
    status: 'calculated',
    delta,
    ratio: ratioBlocked ? null : target.value / source.value,
    relativeChangePct: ratioBlocked ? null : 100 * delta / source.value,
    ratioStatus: ratioBlocked ? 'not_applicable' : 'calculated',
    ratioReason: source.value === 0 ? 'undefined_zero_reference' : (ratioBlocked ? 'affine_or_signed_scale' : null),
    canonicalUnit: null,
    dimension: null,
    diagnosticCodes: ['RECORDED_UNIT_NOT_NORMALIZED'],
    source: { ...sideView(source, fake), value: source.value, unit: source.unit },
    target: { ...sideView(target, fake), value: target.value, unit: target.unit },
    assumptions
  };
}

function numericComparison(source, target, sourceTyped, targetTyped, extraAssumptions) {
  const delta = targetTyped.normalizedValue - sourceTyped.normalizedValue;
  const affine = RATIO_BLOCKED_DIMENSIONS.has(sourceTyped.dimension);
  const signed = sourceTyped.normalizedValue < 0 || targetTyped.normalizedValue < 0;
  const zero = sourceTyped.normalizedValue === 0;
  const ratioBlocked = affine || signed || zero;
  let ratioReason = null;
  if (zero) {
    ratioReason = 'undefined_zero_reference';
  } else if (affine || signed) {
    ratioReason = 'affine_or_signed_scale';
  }
  return {
    status: 'calculated',
    delta,
    ratio: ratioBlocked ? null : targetTyped.normalizedValue / sourceTyped.normalizedValue,
    relativeChangePct: ratioBlocked ? null : 100 * delta / sourceTyped.normalizedValue,
    ratioStatus: ratioBlocked ? 'not_applicable' : 'calculated',
    ratioReason,
    canonicalUnit: sourceTyped.canonicalUnit,
    dimension: sourceTyped.dimension,
    diagnosticCodes: ratioReason ? [ratioReason === 'undefined_zero_reference' ? 'UNDEFINED_ZERO_REFERENCE' : 'RATIO_NOT_APPLICABLE'] : [],
    source: sideView(source, sourceTyped),
    target: sideView(target, targetTyped),
    assumptions: extraAssumptions
  };
}

function measurementQuantity(vessel, kind) {
  const measurement = (vessel.measurements || []).find((item) => item.quantityKind === kind);
  if (!measurement) {
    return null;
  }
  return {
    ...measurement.quantity,
    quantityKind: measurement.quantityKind,
    evidenceId: measurement.evidence ? measurement.evidence.id : measurement.id
  };
}

function descriptorQuantity(result, quantityKind) {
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

/**
 * Pilot source versus manufacturing target.
 * Working volume, nominal volume, and the stored nameplate quotient stay separate records.
 */
export function comparePilotToManufacturing(documents) {
  const vessels = documents['vessel-profiles.json'].vessels;
  const basis = documents['design-basis.json'];
  const source = vessels.find((item) => item.id === basis.sourceVesselId);
  const target = vessels.find((item) => item.id === basis.targetVesselId);
  const sourceMechanics = evaluateVesselMechanics(source);
  const targetMechanics = evaluateVesselMechanics(target);
  const quotient = basis.nominalNameplateQuotient;
  return {
    sourceVesselId: source.id,
    targetVesselId: target.id,
    nameplateQuotient: {
      value: quotient.value,
      unit: quotient.unit,
      basis: quotient.basis,
      role: 'label_ratio',
      isWorkingVolumeComparison: false,
      isCriterion: false,
      note: quotient.note
    },
    workingVolume: compareQuantities(measurementQuantity(source, 'working_volume'), measurementQuantity(target, 'working_volume')),
    nominalVolume: compareQuantities(measurementQuantity(source, 'nominal_volume'), measurementQuantity(target, 'nominal_volume')),
    impellerPower: compareQuantities(measurementQuantity(source, 'impeller_power'), measurementQuantity(target, 'impeller_power')),
    specificPower: compareQuantities(
      descriptorQuantity(sourceMechanics.specificPower, 'specific_power_input'),
      descriptorQuantity(targetMechanics.specificPower, 'specific_power_input')
    ),
    tipSpeed: compareQuantities(
      descriptorQuantity(sourceMechanics.tipSpeed, 'impeller_tip_speed'),
      descriptorQuantity(targetMechanics.tipSpeed, 'impeller_tip_speed')
    )
  };
}
