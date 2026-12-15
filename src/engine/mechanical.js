// MECH-01 and MECH-02.
// specific_power_input divides shaft power by working volume.
// impeller_tip_speed multiplies pi, diameter, and rotational speed in 1/s.
// Neither formula reads expected findings, and neither changes its inputs.
// Oxygen, productivity, yield, and heat stay outside this module.

import { normalizeTypedQuantity } from '../domain/basis.js';
import { normalizeQuantity } from '../domain/units.js';

const SCHEMA_VERSION = '2.0.0';
const FORMULA_VERSION = '2.0.0';
const DATA_CLASS = 'synthetic_demo';

const POWER_LIMITATION = 'descriptor_only: average power density does not prove local shear or mixing equivalence.';
const TIP_LIMITATION = 'Tip speed is a kinematic descriptor, not shear stress, mixing time, or a cell-damage threshold.';
const DIRECT_ASSUMPTION = 'Direct quotient of shaft power and working volume. Nominal volume, nameplate power, and gassed power were not used.';
const ESTIMATE_ABSENT_ASSUMPTION = 'The ungassed correlation path is separate. It stays missing_inputs while power_number or fluid_density is null, and it is not a substitute for shaft power.';
const TIP_ASSUMPTION = 'Rotational speed is converted to 1/s once, then multiplied by pi and diameter. An rpm value is not applied a second time.';

const BASIS_CODES = new Set(['BASIS_MISMATCH', 'UNKNOWN_BASIS', 'BASIS_REQUIRED']);

function fingerprintInputs(inputs) {
  const source = inputs && typeof inputs === 'object' ? inputs : {};
  const body = Object.keys(source).sort().map((key) => {
    const raw = source[key];
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      return {
        key,
        value: finiteOrToken(raw.value),
        unit: raw.unit ?? null
      };
    }
    return { key, value: finiteOrToken(raw), unit: null };
  });
  return JSON.stringify(body);
}

function finiteOrToken(value) {
  if (typeof value === 'number' && !Number.isFinite(value)) {
    if (Number.isNaN(value)) {
      return 'NaN';
    }
    return value > 0 ? 'Infinity' : '-Infinity';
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
    return raw.value === undefined || raw.value === null;
  }
  return false;
}

function originalRecords(inputs) {
  const source = inputs && typeof inputs === 'object' ? inputs : {};
  return Object.keys(source).sort().flatMap((key) => {
    if (key === 'calculationPath' || key === 'impellerId' || Array.isArray(source[key])) {
      return [];
    }
    return [toInputRecord(key, source[key])];
  });
}

function resultEnvelope(formulaId, canonicalUnit, contextId, status, value, inputs, extras) {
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
    inputs: {
      original,
      normalized: extras.normalized || []
    },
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

function basisFailure(formulaId, canonicalUnit, contextId, inputs, limitations, typed, key) {
  return resultEnvelope(formulaId, canonicalUnit, contextId, 'incompatible_basis', null, inputs, {
    limitations,
    diagnosticCodes: ['BASIS_MISMATCH'],
    assumptions: [`${key} was rejected: ${typed.message}`]
  });
}

/**
 * MECH-01. P/V = P_shaft / V_work, in W/m3.
 * calculationPath "ungassed_correlation" is the separate Np·ρ·N³·D⁵/V path.
 * The default path never fills P from that correlation or from a motor rating.
 */
export function evaluateSpecificPowerInput(inputs = {}, contextId = 'unscoped') {
  const source = inputs && typeof inputs === 'object' ? inputs : {};
  if (source.calculationPath === 'ungassed_correlation') {
    return evaluateUngassedCorrelation(source, contextId);
  }

  const powerRaw = source.impeller_power;
  const volumeRaw = source.working_volume;
  const assumptions = [DIRECT_ASSUMPTION];
  if (isMissing(source.power_number) || isMissing(source.fluid_density)) {
    assumptions.push(ESTIMATE_ABSENT_ASSUMPTION);
  }

  if (!isMissing(powerRaw)) {
    const powerTyped = normalizeTypedQuantity(powerRaw, {
      dimension: 'power',
      quantityKind: 'shaft_power'
    });
    if (!powerTyped.ok && BASIS_CODES.has(powerTyped.code)) {
      return basisFailure(
        'specific_power_input',
        'W/m3',
        contextId,
        source,
        [POWER_LIMITATION],
        powerTyped,
        'impeller_power'
      );
    }
  }
  if (!isMissing(volumeRaw)) {
    const volumeTyped = normalizeTypedQuantity(volumeRaw, {
      dimension: 'volume',
      quantityKind: 'working_volume'
    });
    if (!volumeTyped.ok && BASIS_CODES.has(volumeTyped.code)) {
      return basisFailure(
        'specific_power_input',
        'W/m3',
        contextId,
        source,
        [POWER_LIMITATION],
        volumeTyped,
        'working_volume'
      );
    }
  }

  const missing = [];
  if (isMissing(powerRaw)) {
    missing.push('MISSING_INPUT:impeller_power');
  }
  if (isMissing(volumeRaw)) {
    missing.push('MISSING_INPUT:working_volume');
  }
  if (missing.length > 0) {
    return resultEnvelope('specific_power_input', 'W/m3', contextId, 'missing_inputs', null, source, {
      limitations: [POWER_LIMITATION],
      diagnosticCodes: missing,
      assumptions
    });
  }

  const powerTyped = normalizeTypedQuantity(powerRaw, {
    dimension: 'power',
    quantityKind: 'shaft_power'
  });
  const volumeTyped = normalizeTypedQuantity(volumeRaw, {
    dimension: 'volume',
    quantityKind: 'working_volume'
  });
  if (!powerTyped.ok || !volumeTyped.ok) {
    const failed = !powerTyped.ok ? powerTyped : volumeTyped;
    return resultEnvelope('specific_power_input', 'W/m3', contextId, 'invalid_inputs', null, source, {
      limitations: [POWER_LIMITATION],
      diagnosticCodes: [failed.code || 'INVALID_INPUT'],
      assumptions
    });
  }
  if (powerTyped.normalizedValue < 0 || volumeTyped.normalizedValue < 0) {
    const diagnosticCodes = [];
    if (powerTyped.normalizedValue < 0) {
      diagnosticCodes.push('INVALID_INPUT:impeller_power');
    }
    if (volumeTyped.normalizedValue < 0) {
      diagnosticCodes.push('INVALID_INPUT:working_volume');
    }
    return resultEnvelope('specific_power_input', 'W/m3', contextId, 'invalid_inputs', null, source, {
      limitations: [POWER_LIMITATION],
      diagnosticCodes,
      assumptions
    });
  }
  if (volumeTyped.normalizedValue === 0) {
    return resultEnvelope('specific_power_input', 'W/m3', contextId, 'invalid_inputs', null, source, {
      limitations: [POWER_LIMITATION],
      diagnosticCodes: ['INVALID_INPUT:working_volume'],
      assumptions: assumptions.concat(['Working volume of zero would divide the power. That quotient is not reported.'])
    });
  }
  if (powerTyped.normalizedValue === 0 && powerRaw.valueKind && powerRaw.valueKind !== 'measured_zero') {
    return resultEnvelope('specific_power_input', 'W/m3', contextId, 'invalid_inputs', null, source, {
      limitations: [POWER_LIMITATION],
      diagnosticCodes: ['ZERO_WITHOUT_MEASURED_ZERO'],
      assumptions
    });
  }

  const value = powerTyped.normalizedValue / volumeTyped.normalizedValue;
  if (!Number.isFinite(value)) {
    return resultEnvelope('specific_power_input', 'W/m3', contextId, 'invalid_inputs', null, source, {
      limitations: [POWER_LIMITATION],
      diagnosticCodes: ['NON_FINITE'],
      assumptions
    });
  }
  if (powerTyped.normalizedValue === 0) {
    assumptions.push('Shaft power is a measured zero, so specific power is zero. The zero does not stand in for a missing volume.');
  }
  return resultEnvelope('specific_power_input', 'W/m3', contextId, 'calculated', value, source, {
    limitations: [POWER_LIMITATION],
    assumptions,
    normalized: [
      normalizedRecord('impeller_power', powerTyped, powerRaw),
      normalizedRecord('working_volume', volumeTyped, volumeRaw)
    ]
  });
}

function evaluateUngassedCorrelation(source, contextId) {
  const keys = ['power_number', 'fluid_density', 'rotational_speed', 'impeller_diameter', 'working_volume'];
  const missing = keys.filter((key) => isMissing(source[key])).map((key) => `MISSING_INPUT:${key}`);
  if (missing.length > 0) {
    return resultEnvelope('specific_power_input', 'W/m3', contextId, 'missing_inputs', null, source, {
      limitations: [POWER_LIMITATION],
      diagnosticCodes: missing,
      assumptions: ['Ungassed correlation P = Np·ρ·N³·D⁵ was requested. Missing inputs are not replaced by the direct shaft-power quotient.']
    });
  }

  const powerNumber = normalizeQuantity(source.power_number, { dimension: 'dimensionless' });
  const density = normalizeQuantity(source.fluid_density, { dimension: 'mass_concentration' });
  const speed = normalizeQuantity(source.rotational_speed, { dimension: 'frequency' });
  const diameter = normalizeQuantity(source.impeller_diameter, { dimension: 'length' });
  const volumeTyped = normalizeTypedQuantity(source.working_volume, {
    dimension: 'volume',
    quantityKind: 'working_volume'
  });
  const typed = [powerNumber, density, speed, diameter, volumeTyped];
  const failed = typed.find((item) => !item.ok);
  if (failed) {
    const status = BASIS_CODES.has(failed.code) ? 'incompatible_basis' : 'invalid_inputs';
    return resultEnvelope('specific_power_input', 'W/m3', contextId, status, null, source, {
      limitations: [POWER_LIMITATION],
      diagnosticCodes: [failed.code],
      assumptions: ['Ungassed correlation inputs failed unit or basis checks. Direct shaft power was not substituted.']
    });
  }
  if (volumeTyped.normalizedValue <= 0 || speed.normalizedValue < 0 || diameter.normalizedValue <= 0 || density.normalizedValue < 0 || powerNumber.normalizedValue < 0) {
    return resultEnvelope('specific_power_input', 'W/m3', contextId, 'invalid_inputs', null, source, {
      limitations: [POWER_LIMITATION],
      diagnosticCodes: ['INVALID_INPUT:working_volume'],
      assumptions: ['The ungassed correlation does not divide by a zero working volume.']
    });
  }

  const power = powerNumber.normalizedValue
    * density.normalizedValue
    * speed.normalizedValue ** 3
    * diameter.normalizedValue ** 5;
  const value = power / volumeTyped.normalizedValue;
  if (!Number.isFinite(value)) {
    return resultEnvelope('specific_power_input', 'W/m3', contextId, 'invalid_inputs', null, source, {
      limitations: [POWER_LIMITATION],
      diagnosticCodes: ['NON_FINITE'],
      assumptions: []
    });
  }
  return resultEnvelope('specific_power_input', 'W/m3', contextId, 'calculated', value, source, {
    limitations: [POWER_LIMITATION, 'Ungassed correlation only. This is not gassed power and not a motor nameplate.'],
    assumptions: ['P = Np·ρ·N³·D⁵ with N in 1/s and D in m, then divided by working volume.'],
    normalized: [
      normalizedRecord('power_number', powerNumber, source.power_number),
      normalizedRecord('fluid_density', density, source.fluid_density),
      normalizedRecord('rotational_speed', speed, source.rotational_speed),
      normalizedRecord('impeller_diameter', diameter, source.impeller_diameter),
      normalizedRecord('working_volume', volumeTyped, source.working_volume)
    ]
  });
}

function listedImpellers(source) {
  const listed = [];
  if (Array.isArray(source.impellers)) {
    for (const item of source.impellers) {
      if (!item || typeof item !== 'object') {
        continue;
      }
      listed.push({
        impellerId: item.impellerId || item.id || null,
        diameter: item.impeller_diameter || item.diameter || null
      });
    }
  }
  if (Array.isArray(source.impeller_diameter)) {
    for (const item of source.impeller_diameter) {
      listed.push({
        impellerId: item && item.impellerId ? item.impellerId : null,
        diameter: item
      });
    }
  }
  return listed;
}

function resolveDiameter(source) {
  const listed = listedImpellers(source);
  if (listed.length > 1) {
    const requested = typeof source.impellerId === 'string' && source.impellerId.length > 0
      ? source.impellerId
      : null;
    if (!requested) {
      return { ambiguous: true };
    }
    const matches = listed.filter((item) => item.impellerId === requested);
    if (matches.length !== 1 || isMissing(matches[0].diameter)) {
      return { ambiguous: true };
    }
    return { diameter: matches[0].diameter, impellerId: requested };
  }
  if (listed.length === 1 && !isMissing(listed[0].diameter)) {
    return { diameter: listed[0].diameter, impellerId: listed[0].impellerId };
  }
  return { diameter: source.impeller_diameter, impellerId: null };
}

function chooseSpeed(source) {
  const primary = source.rotational_speed;
  const rpm = source.rotational_speed_rpm;
  if (!isMissing(primary)) {
    return { raw: primary, alsoRpm: !isMissing(rpm) ? rpm : null };
  }
  if (!isMissing(rpm)) {
    return { raw: rpm, alsoRpm: null };
  }
  return { raw: null, alsoRpm: null };
}

/**
 * MECH-02. v_tip = pi · D · N, with D in m and N in 1/s.
 * More than one impeller and no impellerId blocks the result. Diameters are not averaged.
 */
export function evaluateImpellerTipSpeed(inputs = {}, contextId = 'unscoped') {
  const source = inputs && typeof inputs === 'object' ? inputs : {};
  const selection = resolveDiameter(source);
  if (selection.ambiguous) {
    return resultEnvelope('impeller_tip_speed', 'm/s', contextId, 'invalid_inputs', null, source, {
      limitations: [TIP_LIMITATION],
      diagnosticCodes: ['AMBIGUOUS_IMPELLER_SELECTION'],
      assumptions: ['Multiple impellers were present and no single impellerId was selected. Diameters were not blended.']
    });
  }

  const speedChoice = chooseSpeed(source);
  const diameterRaw = selection.diameter;
  const missing = [];
  if (isMissing(speedChoice.raw)) {
    missing.push('MISSING_INPUT:rotational_speed');
  }
  if (isMissing(diameterRaw)) {
    missing.push('MISSING_INPUT:impeller_diameter');
  }
  if (missing.length > 0) {
    return resultEnvelope('impeller_tip_speed', 'm/s', contextId, 'missing_inputs', null, source, {
      limitations: [TIP_LIMITATION],
      diagnosticCodes: missing,
      assumptions: [TIP_ASSUMPTION]
    });
  }

  const speed = normalizeQuantity(speedChoice.raw, { dimension: 'frequency' });
  const diameter = normalizeQuantity(diameterRaw, { dimension: 'length' });
  if (!speed.ok || !diameter.ok) {
    const failed = !speed.ok ? speed : diameter;
    return resultEnvelope('impeller_tip_speed', 'm/s', contextId, 'invalid_inputs', null, source, {
      limitations: [TIP_LIMITATION],
      diagnosticCodes: [failed.code],
      assumptions: [TIP_ASSUMPTION]
    });
  }
  if (speedChoice.alsoRpm) {
    const rpmTyped = normalizeQuantity(speedChoice.alsoRpm, { dimension: 'frequency' });
    if (rpmTyped.ok) {
      const scale = Math.max(1, Math.abs(speed.normalizedValue));
      if (Math.abs(rpmTyped.normalizedValue - speed.normalizedValue) > 1e-9 * scale) {
        return resultEnvelope('impeller_tip_speed', 'm/s', contextId, 'invalid_inputs', null, source, {
          limitations: [TIP_LIMITATION],
          diagnosticCodes: ['ROTATIONAL_SPEED_CONFLICT'],
          assumptions: ['rotational_speed and rotational_speed_rpm do not name the same 1/s value, so neither was multiplied.']
        });
      }
    }
  }
  if (speed.normalizedValue < 0 || diameter.normalizedValue <= 0) {
    return resultEnvelope('impeller_tip_speed', 'm/s', contextId, 'invalid_inputs', null, source, {
      limitations: [TIP_LIMITATION],
      diagnosticCodes: ['INVALID_INPUT:impeller_diameter'],
      assumptions: [TIP_ASSUMPTION]
    });
  }

  const assumptions = [TIP_ASSUMPTION];
  if (speedChoice.alsoRpm) {
    assumptions.push('rotational_speed_rpm agrees with rotational_speed after conversion to 1/s and was not multiplied again.');
  }
  if (selection.impellerId) {
    assumptions.push(`Impeller ${selection.impellerId} was selected. Other diameters were not used.`);
  }
  const value = Math.PI * diameter.normalizedValue * speed.normalizedValue;
  if (!Number.isFinite(value)) {
    return resultEnvelope('impeller_tip_speed', 'm/s', contextId, 'invalid_inputs', null, source, {
      limitations: [TIP_LIMITATION],
      diagnosticCodes: ['NON_FINITE'],
      assumptions
    });
  }
  return resultEnvelope('impeller_tip_speed', 'm/s', contextId, 'calculated', value, source, {
    limitations: [TIP_LIMITATION],
    assumptions,
    normalized: [
      normalizedRecord('rotational_speed', speed, speedChoice.raw),
      normalizedRecord('impeller_diameter', diameter, diameterRaw)
    ]
  });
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

/**
 * Read one vessel's mechanical measurements into evaluator inputs.
 * A single impeller_diameter stays one object. Several become an impeller list.
 */
export function mechanicalInputsFromVessel(vessel) {
  const grouped = new Map();
  for (const measurement of vessel && Array.isArray(vessel.measurements) ? vessel.measurements : []) {
    if (!grouped.has(measurement.quantityKind)) {
      grouped.set(measurement.quantityKind, []);
    }
    grouped.get(measurement.quantityKind).push(quantityFromMeasurement(measurement));
  }
  const only = (kind) => {
    const rows = grouped.get(kind) || [];
    if (rows.length === 1) {
      return rows[0];
    }
    return null;
  };
  const diameters = grouped.get('impeller_diameter') || [];
  const inputs = {
    impeller_power: only('impeller_power'),
    working_volume: only('working_volume'),
    rotational_speed: only('rotational_speed'),
    rotational_speed_rpm: only('rotational_speed_rpm'),
    power_number: only('power_number'),
    fluid_density: only('fluid_density'),
    impeller_diameter: diameters.length === 1 ? diameters[0] : null
  };
  if (diameters.length > 1) {
    inputs.impellers = diameters.map((diameter) => ({
      impellerId: diameter.impellerId || null,
      impeller_diameter: diameter
    }));
    inputs.impeller_diameter = null;
  }
  return inputs;
}

/** Evaluate both mechanical formulas for one vessel. The vessel object is not modified. */
export function evaluateVesselMechanics(vessel) {
  const inputs = mechanicalInputsFromVessel(vessel);
  const contextId = vessel && typeof vessel.id === 'string' ? vessel.id : 'unscoped';
  return {
    specificPower: evaluateSpecificPowerInput({
      impeller_power: inputs.impeller_power,
      working_volume: inputs.working_volume,
      power_number: inputs.power_number,
      fluid_density: inputs.fluid_density
    }, contextId),
    tipSpeed: evaluateImpellerTipSpeed({
      rotational_speed: inputs.rotational_speed,
      rotational_speed_rpm: inputs.rotational_speed_rpm,
      impeller_diameter: inputs.impeller_diameter,
      impellers: inputs.impellers,
      impellerId: inputs.impellerId
    }, contextId)
  };
}
