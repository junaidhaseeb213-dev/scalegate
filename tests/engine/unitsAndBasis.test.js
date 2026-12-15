'use strict';

// S2.1 unit and basis checks.
// These tests convert and reject quantities. They do not evaluate formulas.

const test = require('node:test');
const assert = require('node:assert/strict');

function close(actual, expected, label) {
  const scale = Math.max(1, Math.abs(expected));
  assert.ok(Math.abs(actual - expected) <= 1e-9 * scale, `${label}: ${actual} vs ${expected}`);
}

test('S2.1 converts whitelisted units and round-trips them', async () => {
  const { normalizeQuantity, convertToUnit, listRegisteredUnits } = await import('../../src/domain/units.js');

  const cases = [
    [{ value: 500, unit: 'L', sourceRef: 'synthetic-fixture://PF-PROT-001/units/pilot-nominal-litres' }, 0.5, 'm3', 'volume'],
    [{ value: 1000, unit: 'mL', sourceRef: 'synthetic-fixture://PF-PROT-001/units/millilitre' }, 0.001, 'm3', 'volume'],
    [{ value: 18, unit: 'cm', sourceRef: 'synthetic-fixture://PF-PROT-001/units/centimetre' }, 0.18, 'm', 'length'],
    [{ value: 600, unit: 'mm', sourceRef: 'synthetic-fixture://PF-PROT-001/units/millimetre' }, 0.6, 'm', 'length'],
    [{ value: 1, unit: 'cm2', sourceRef: 'synthetic-fixture://PF-PROT-001/units/square-centimetre' }, 1e-4, 'm2', 'area'],
    [{ value: 1, unit: 'min', sourceRef: 'synthetic-fixture://PF-PROT-001/units/minute' }, 60, 's', 'time'],
    [{ value: 1, unit: 'h', sourceRef: 'synthetic-fixture://PF-PROT-001/units/hour' }, 3600, 's', 'time'],
    [{ value: 15, unit: 'kW', sourceRef: 'synthetic-fixture://PF-PROT-001/units/kilowatt' }, 15000, 'W', 'power'],
    [{ value: 1, unit: 'W/L', sourceRef: 'synthetic-fixture://PF-PROT-001/units/watt-per-litre' }, 1000, 'W/m3', 'power_density'],
    [{ value: 1, unit: 'kW/m3', sourceRef: 'synthetic-fixture://PF-PROT-001/units/kilowatt-per-cubic-metre' }, 1000, 'W/m3', 'power_density'],
    [{ value: 4, unit: 'g/L', sourceRef: 'synthetic-fixture://PF-PROT-001/units/grams-per-litre' }, 4, 'kg/m3', 'mass_concentration'],
    [{ value: 1000, unit: 'mg/L', sourceRef: 'synthetic-fixture://PF-PROT-001/units/milligrams-per-litre' }, 1, 'kg/m3', 'mass_concentration'],
    [{ value: 2, unit: 'g', sourceRef: 'synthetic-fixture://PF-PROT-001/units/gram' }, 0.002, 'kg', 'mass'],
    [{ value: 3600, unit: 'g/(L*h)', sourceRef: 'synthetic-fixture://PF-PROT-001/units/grams-per-litre-hour' }, 1, 'kg/(m3*s)', 'mass_volumetric_rate'],
    [{ value: 3600, unit: 'mg/(L*h)', sourceRef: 'synthetic-fixture://PF-PROT-001/units/milligrams-per-litre-hour' }, 0.001, 'kg/(m3*s)', 'mass_volumetric_rate'],
    [{ value: 1, unit: 'mmol/L', sourceRef: 'synthetic-fixture://PF-PROT-001/units/millimolar' }, 1, 'mol/m3', 'molar_concentration'],
    [{ value: 3600, unit: 'mmol/(L*h)', sourceRef: 'synthetic-fixture://PF-PROT-001/units/millimolar-per-hour' }, 1, 'mol/(m3*s)', 'molar_rate'],
    [{ value: 1, unit: 'mol/m3/s', sourceRef: 'synthetic-fixture://PF-PROT-001/units/molar-rate-alias' }, 1, 'mol/(m3*s)', 'molar_rate'],
    [{ value: 80, unit: 'U/mL', sourceRef: 'synthetic-fixture://PF-PROT-001/units/lab-activity' }, 8e7, 'U/m3', 'enzyme_activity_concentration'],
    [{ value: 1, unit: 'U/L', sourceRef: 'synthetic-fixture://PF-PROT-001/units/activity-per-litre' }, 1000, 'U/m3', 'enzyme_activity_concentration'],
    [{ value: 3600, unit: 'U/(mL*h)', sourceRef: 'synthetic-fixture://PF-PROT-001/units/activity-rate' }, 1e6, 'U/(m3*s)', 'enzyme_volumetric_rate'],
    [{ value: 3600, unit: 'U/mL/h', sourceRef: 'synthetic-fixture://PF-PROT-001/units/activity-rate-alias' }, 1e6, 'U/(m3*s)', 'enzyme_volumetric_rate'],
    [{ value: 1, unit: 'kW/(m2*K)', sourceRef: 'synthetic-fixture://PF-PROT-001/units/heat-transfer' }, 1000, 'W/(m2*K)', 'heat_transfer_coefficient'],
    [{ value: 1.2, unit: 'bar', sourceRef: 'synthetic-fixture://PF-PROT-001/units/bar' }, 1.2e5, 'Pa', 'pressure'],
    [{ value: 10, unit: 'mbar', sourceRef: 'synthetic-fixture://PF-PROT-001/units/millibar' }, 1000, 'Pa', 'pressure'],
    [{ value: 1, unit: 'kPa', sourceRef: 'synthetic-fixture://PF-PROT-001/units/kilopascal' }, 1000, 'Pa', 'pressure'],
    [{ value: 2, unit: 'ratio', sourceRef: 'synthetic-fixture://PF-PROT-001/units/ratio' }, 2, '1', 'dimensionless']
  ];

  for (const [input, normalizedValue, canonicalUnit, dimension] of cases) {
    const before = JSON.stringify(input);
    const result = normalizeQuantity(input);
    assert.equal(JSON.stringify(input), before, input.sourceRef);
    assert.equal(result.ok, true, input.sourceRef);
    assert.deepEqual(result.original, { value: input.value, unit: input.unit });
    close(result.normalizedValue, normalizedValue, input.sourceRef);
    assert.equal(result.canonicalUnit, canonicalUnit, input.sourceRef);
    assert.equal(result.dimension, dimension, input.sourceRef);
    assert.equal(result.sourceRef, input.sourceRef);
  }

  const litres = convertToUnit(
    { value: 0.5, unit: 'm3', sourceRef: 'synthetic-fixture://PF-PROT-001/units/pilot-nominal-litres' },
    'L'
  );
  assert.equal(litres.ok, true);
  close(litres.value, 500, 'm3 to L');

  const perMinute = convertToUnit(
    { value: 3, unit: '1/s', sourceRef: 'synthetic-fixture://PF-PROT-001/units/pilot-rpm' },
    'rpm'
  );
  assert.equal(perMinute.ok, true);
  close(perMinute.value, 180, '1/s to rpm');

  for (const entry of listRegisteredUnits()) {
    for (const value of [0, 12.5]) {
      const forward = normalizeQuantity({ value, unit: entry.unit });
      assert.equal(forward.ok, true, entry.unit);
      const back = convertToUnit({ value: forward.normalizedValue, unit: forward.canonicalUnit }, entry.unit);
      assert.equal(back.ok, true, entry.unit);
      close(back.value, value, `${entry.unit} round trip`);
    }
  }
});

test('S2.1 keeps absolute Celsius and temperature differences apart', async () => {
  const { normalizeQuantity } = await import('../../src/domain/units.js');
  const absolute = normalizeQuantity({
    value: 25,
    unit: '\u00B0C',
    sourceRef: 'synthetic-fixture://PF-PROT-001/units/absolute-celsius'
  });
  const alias = normalizeQuantity({
    value: 25,
    unit: 'degC',
    sourceRef: 'synthetic-fixture://PF-PROT-001/units/absolute-celsius'
  });
  const difference = normalizeQuantity({
    value: 25,
    unit: '\u0394\u00B0C',
    sourceRef: 'synthetic-fixture://PF-PROT-001/units/difference-celsius'
  });
  const differenceAlias = normalizeQuantity({
    value: 25,
    unit: 'delta_C',
    sourceRef: 'synthetic-fixture://PF-PROT-001/units/difference-celsius'
  });
  assert.equal(absolute.ok, true);
  assert.equal(alias.ok, true);
  close(absolute.normalizedValue, 298.15, '25 C');
  close(alias.normalizedValue, 298.15, '25 degC');
  assert.equal(absolute.canonicalUnit, 'K');
  assert.equal(absolute.dimension, 'temperature_absolute');
  assert.equal(difference.ok, true);
  assert.equal(differenceAlias.ok, true);
  close(difference.normalizedValue, 25, '25 delta C');
  close(differenceAlias.normalizedValue, 25, '25 delta_C');
  assert.equal(difference.canonicalUnit, 'delta_K');
  assert.equal(difference.dimension, 'temperature_difference');
  assert.notEqual(difference.normalizedValue, absolute.normalizedValue);

  const cold = normalizeQuantity({ value: -10, unit: '\u00B0C' });
  close(cold.normalizedValue, 263.15, '-10 C');
  const negativeDelta = normalizeQuantity({ value: -5, unit: 'delta_degC' });
  close(negativeDelta.normalizedValue, -5, '-5 delta');
  assert.notEqual(negativeDelta.normalizedValue, 268.15);
});

test('S2.1 treats rotation aliases as one frequency scale', async () => {
  const { normalizeQuantity } = await import('../../src/domain/units.js');
  const sourceRef = 'synthetic-fixture://PF-PROT-001/units/pilot-rpm';
  const aliases = ['1/s', 's-1', 'rev/s', 'rps'].map((unit) => normalizeQuantity({ value: 3, unit, sourceRef }));
  for (const result of aliases) {
    assert.equal(result.ok, true, result.original.unit);
    close(result.normalizedValue, 3, result.original.unit);
    assert.equal(result.canonicalUnit, '1/s');
    assert.equal(result.dimension, 'frequency');
  }
  const rpm = normalizeQuantity({ value: 180, unit: 'rpm', sourceRef });
  const perMinute = normalizeQuantity({ value: 180, unit: '1/min', sourceRef });
  close(rpm.normalizedValue, 3, 'rpm');
  close(perMinute.normalizedValue, 3, '1/min');
  const perHour = normalizeQuantity({ value: 3600, unit: '1/h', sourceRef });
  const perHourAlias = normalizeQuantity({ value: 3600, unit: 'h-1', sourceRef });
  close(perHour.normalizedValue, 1, '1/h');
  close(perHourAlias.normalizedValue, 1, 'h-1');
  const radians = normalizeQuantity({ value: 2 * Math.PI, unit: 'rad/s', sourceRef });
  close(radians.normalizedValue, 1, 'rad/s');
});

test('S2.1 rejects unknown, ambiguous, and non-finite units without mutating the input', async () => {
  const { normalizeQuantity, convertToUnit } = await import('../../src/domain/units.js');
  const unknown = ['gallon', 'RPM', 'ml', 'l', 'g/kg', 'U/g', 'm3/m3', ' rpm'];
  for (const unit of unknown) {
    const input = { value: 1, unit, sourceRef: 'synthetic-fixture://PF-PROT-001/units/rejected' };
    const before = JSON.stringify(input);
    const result = normalizeQuantity(input);
    assert.equal(JSON.stringify(input), before);
    assert.equal(result.ok, false, unit);
    assert.equal(result.code, 'UNKNOWN_UNIT', unit);
    assert.equal(typeof result.message, 'string');
    assert.equal(Object.hasOwn(result, 'normalizedValue'), false);
  }

  for (const unit of ['C', 'N', 'bar(g)', 'kPaa']) {
    const result = normalizeQuantity({
      value: 1,
      unit,
      sourceRef: 'synthetic-fixture://PF-PROT-001/units/ambiguous'
    });
    assert.equal(result.ok, false, unit);
    assert.equal(result.code, 'AMBIGUOUS_UNIT', unit);
    assert.match(result.message, /Source: synthetic-fixture:\/\/PF-PROT-001\/units\/ambiguous/);
  }

  const gauge = normalizeQuantity({ value: 1.2, unit: 'bar(g)' });
  assert.equal(gauge.ok, false);
  assert.equal(gauge.code, 'AMBIGUOUS_UNIT');
  assert.notEqual(gauge.normalizedValue, 1.2e5);

  for (const value of [NaN, Infinity, -Infinity]) {
    const input = { value, unit: 'm3', sourceRef: 'synthetic-fixture://PF-PROT-001/units/non-finite' };
    const result = normalizeQuantity(input);
    assert.equal(result.ok, false);
    assert.equal(result.code, 'NON_FINITE');
    assert.equal(input.unit, 'm3');
  }

  const mismatch = normalizeQuantity(
    { value: 1, unit: 'm', sourceRef: 'synthetic-fixture://PF-PROT-001/units/length-as-volume' },
    { dimension: 'volume' }
  );
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.code, 'DIMENSION_MISMATCH');

  const activityAsMass = normalizeQuantity(
    { value: 80, unit: 'U/mL', sourceRef: 'synthetic-fixture://PF-PROT-001/units/lab-activity' },
    { dimension: 'mass_concentration' }
  );
  assert.equal(activityAsMass.ok, false);
  assert.equal(activityAsMass.code, 'DIMENSION_MISMATCH');

  const crossed = convertToUnit({ value: 25, unit: '\u00B0C' }, '\u0394\u00B0C');
  assert.equal(crossed.ok, false);
  assert.equal(crossed.code, 'DIMENSION_MISMATCH');
  assert.match(crossed.message, /273\.15/);
});

test('S2.1 converts molar mass only when the caller passes one', async () => {
  const {
    normalizeQuantity,
    convertUsingMolarMass,
    OXYGEN_MOLAR_MASS_KG_PER_MOL
  } = await import('../../src/domain/units.js');
  const oxygen = {
    value: 1,
    unit: 'g/L',
    quantityKind: 'oxygen_mass',
    sourceRef: 'synthetic-fixture://PF-PROT-001/units/oxygen-mass-concentration'
  };
  const held = convertUsingMolarMass(oxygen, { direction: 'mass_to_molar' });
  assert.equal(held.ok, false);
  assert.equal(held.code, 'MOLAR_MASS_REQUIRED');
  assert.match(held.message, /0\.0319988/);

  const mass = normalizeQuantity(oxygen);
  assert.equal(mass.dimension, 'mass_concentration');
  assert.equal(mass.normalizedValue, 1);
  assert.equal(mass.canonicalUnit, 'kg/m3');

  const converted = convertUsingMolarMass(oxygen, {
    direction: 'mass_to_molar',
    molarMassKgPerMol: OXYGEN_MOLAR_MASS_KG_PER_MOL
  });
  assert.equal(converted.ok, true);
  assert.equal(converted.dimension, 'molar_concentration');
  assert.equal(converted.canonicalUnit, 'mol/m3');
  close(converted.normalizedValue, 1 / OXYGEN_MOLAR_MASS_KG_PER_MOL, 'oxygen mol/m3');
  assert.equal(oxygen.unit, 'g/L');

  const substrate = convertUsingMolarMass({
    value: 4,
    unit: 'g/L',
    quantityKind: 'substrate_mass',
    sourceRef: 'synthetic-fixture://PF-PROT-001/basis/substrate-mass'
  }, {
    direction: 'mass_to_molar',
    molarMassKgPerMol: OXYGEN_MOLAR_MASS_KG_PER_MOL
  });
  assert.equal(substrate.ok, false);
  assert.equal(substrate.code, 'BASIS_MISMATCH');
  assert.equal(Object.hasOwn(substrate, 'normalizedValue'), false);
});

test('S2.1 rejects incompatible bases even when the dimensions match', async () => {
  const { normalizeTypedQuantity } = await import('../../src/domain/basis.js');

  const nominal = {
    value: 500,
    unit: 'L',
    quantityKind: 'nominal_volume',
    sourceRef: 'synthetic-fixture://PF-PROT-001/basis/pilot-nominal-volume'
  };
  const nominalOk = normalizeTypedQuantity(nominal, {
    dimension: 'volume',
    quantityKind: 'nominal_volume'
  });
  assert.equal(nominalOk.ok, true);
  close(nominalOk.normalizedValue, 0.5, 'nominal litres');
  assert.equal(nominalOk.original.unit, 'L');

  const workingRejected = normalizeTypedQuantity(nominal, {
    dimension: 'volume',
    quantityKind: 'working_volume'
  });
  assert.equal(workingRejected.ok, false);
  assert.equal(workingRejected.code, 'BASIS_MISMATCH');
  assert.equal(Object.hasOwn(workingRejected, 'normalizedValue'), false);
  assert.match(workingRejected.message, /synthetic-fixture:\/\/PF-PROT-001\/basis\/pilot-nominal-volume/);
  assert.equal(nominal.quantityKind, 'nominal_volume');

  const totalRejected = normalizeTypedQuantity({
    value: 0.5,
    unit: 'm3',
    quantityKind: 'total_volume',
    sourceRef: 'synthetic-fixture://PF-PROT-001/basis/pilot-total-volume'
  }, {
    dimension: 'volume',
    quantityKind: 'working_volume'
  });
  assert.equal(totalRejected.code, 'BASIS_MISMATCH');

  const shaft = normalizeTypedQuantity({
    value: 400,
    unit: 'W',
    quantityKind: 'impeller_power',
    basis: 'shaft_power',
    sourceRef: 'synthetic-fixture://PF-PROT-001/basis/pilot-shaft-power'
  }, {
    dimension: 'power',
    quantityKind: 'shaft_power'
  });
  assert.equal(shaft.ok, true);
  assert.equal(shaft.normalizedValue, 400);

  const nameplate = normalizeTypedQuantity({
    value: 15,
    unit: 'kW',
    quantityKind: 'nameplate_power',
    sourceRef: 'synthetic-fixture://PF-PROT-001/basis/nameplate-power'
  }, {
    dimension: 'power',
    quantityKind: 'shaft_power'
  });
  assert.equal(nameplate.ok, false);
  assert.equal(nameplate.code, 'BASIS_MISMATCH');
  assert.equal(Object.hasOwn(nameplate, 'normalizedValue'), false);
  assert.match(nameplate.message, /nameplate_power/);

  const electrical = normalizeTypedQuantity({
    value: 15,
    unit: 'kW',
    basis: 'rated_electrical_power',
    sourceRef: 'synthetic-fixture://PF-PROT-001/basis/nameplate-power'
  }, {
    dimension: 'power',
    basis: 'impeller_power'
  });
  assert.equal(electrical.code, 'BASIS_MISMATCH');

  const activity = {
    value: 80,
    unit: 'U/mL',
    quantityKind: 'enzyme_activity',
    sourceRef: 'synthetic-fixture://PF-PROT-001/basis/lab-activity'
  };
  const blockedAssay = normalizeTypedQuantity(activity, {
    dimension: 'mass_concentration',
    quantityKind: 'protein_mass_concentration'
  });
  assert.equal(blockedAssay.ok, false);
  assert.equal(blockedAssay.code, 'ASSAY_CONVERSION_BLOCKED');
  assert.equal(Object.hasOwn(blockedAssay, 'normalizedValue'), false);

  const blockedReverse = normalizeTypedQuantity({
    value: 1,
    unit: 'g/L',
    quantityKind: 'protein_mass_concentration',
    sourceRef: 'synthetic-fixture://PF-PROT-001/basis/protein-mass'
  }, {
    dimension: 'enzyme_activity_concentration',
    quantityKind: 'enzyme_activity',
    assayConversion: { factor: 1000, validated: false, sourceRef: 'synthetic-fixture://PF-PROT-001/basis/unvalidated-factor' }
  });
  assert.equal(blockedReverse.code, 'ASSAY_CONVERSION_BLOCKED');

  const missingSource = normalizeTypedQuantity({
    value: 1,
    unit: 'g/L',
    quantityKind: 'protein_mass_concentration',
    sourceRef: 'synthetic-fixture://PF-PROT-001/basis/protein-mass'
  }, {
    dimension: 'enzyme_activity_concentration',
    quantityKind: 'enzyme_activity',
    assayConversion: { factor: 1000, validated: true }
  });
  assert.equal(missingSource.code, 'ASSAY_CONVERSION_BLOCKED');

  const opened = normalizeTypedQuantity({
    value: 1,
    unit: 'g/L',
    quantityKind: 'protein_mass_concentration',
    sourceRef: 'synthetic-fixture://PF-PROT-001/basis/protein-mass'
  }, {
    dimension: 'enzyme_activity_concentration',
    quantityKind: 'enzyme_activity',
    assayConversion: {
      factor: 1000,
      validated: true,
      sourceRef: 'synthetic-fixture://PF-PROT-001/basis/assay-factor-test-only'
    }
  });
  assert.equal(opened.ok, true);
  assert.equal(opened.normalizedValue, 1000);
  assert.equal(opened.canonicalUnit, 'U/m3');
  assert.equal(opened.assayConversion.sourceRef, 'synthetic-fixture://PF-PROT-001/basis/assay-factor-test-only');

  const ignoredFactor = normalizeTypedQuantity(activity, {
    dimension: 'enzyme_activity_concentration',
    quantityKind: 'enzyme_activity',
    assayConversion: {
      factor: 1000,
      validated: true,
      sourceRef: 'synthetic-fixture://PF-PROT-001/basis/assay-factor-test-only'
    }
  });
  assert.equal(ignoredFactor.ok, true);
  assert.equal(ignoredFactor.normalizedValue, 8e7);
  assert.equal(Object.hasOwn(ignoredFactor, 'assayConversion'), false);

  const wet = normalizeTypedQuantity({
    value: 2,
    unit: 'g/L',
    quantityKind: 'biomass_wet_mass',
    sourceRef: 'synthetic-fixture://PF-PROT-001/basis/wet-biomass'
  }, {
    dimension: 'mass_concentration',
    quantityKind: 'biomass_dry_mass'
  });
  assert.equal(wet.ok, false);
  assert.equal(wet.code, 'BASIS_MISMATCH');
  assert.equal(Object.hasOwn(wet, 'normalizedValue'), false);

  const oxygenVsSubstrate = normalizeTypedQuantity({
    value: 4,
    unit: 'g/L',
    quantityKind: 'substrate_mass',
    sourceRef: 'synthetic-fixture://PF-PROT-001/basis/substrate-mass'
  }, {
    dimension: 'mass_concentration',
    quantityKind: 'oxygen_mass'
  });
  assert.equal(oxygenVsSubstrate.code, 'BASIS_MISMATCH');

  const gauge = normalizeTypedQuantity({
    value: 1.2,
    unit: 'bar',
    basis: 'pressure_gauge',
    sourceRef: 'synthetic-fixture://PF-PROT-001/basis/gauge-pressure'
  }, {
    dimension: 'pressure',
    basis: 'pressure_absolute'
  });
  assert.equal(gauge.ok, false);
  assert.equal(gauge.code, 'BASIS_MISMATCH');
  assert.equal(Object.hasOwn(gauge, 'normalizedValue'), false);

  const absoluteAsDelta = normalizeTypedQuantity({
    value: 25,
    unit: '\u00B0C',
    quantityKind: 'temperature_difference',
    sourceRef: 'synthetic-fixture://PF-PROT-001/basis/temperature-difference'
  }, {
    dimension: 'temperature_difference',
    quantityKind: 'temperature_difference'
  });
  assert.equal(absoluteAsDelta.ok, false);
  assert.equal(absoluteAsDelta.code, 'DIMENSION_MISMATCH');
  assert.match(absoluteAsDelta.message, /273\.15/);
  assert.equal(Object.hasOwn(absoluteAsDelta, 'normalizedValue'), false);

  const delta = normalizeTypedQuantity({
    value: 25,
    unit: '\u0394\u00B0C',
    quantityKind: 'temperature_difference',
    sourceRef: 'synthetic-fixture://PF-PROT-001/units/difference-celsius'
  }, {
    dimension: 'temperature_difference',
    quantityKind: 'temperature_difference'
  });
  assert.equal(delta.ok, true);
  assert.equal(delta.normalizedValue, 25);
  assert.equal(delta.canonicalUnit, 'delta_K');

  const duty = normalizeTypedQuantity({
    value: 4,
    unit: 'kW',
    basis: 'rated_duty',
    sourceRef: 'synthetic-fixture://PF-PROT-001/basis/rated-duty'
  }, {
    dimension: 'power',
    basis: 'process_demand'
  });
  assert.equal(duty.code, 'BASIS_MISMATCH');

  const calculatedVsRated = normalizeTypedQuantity({
    value: 4,
    unit: 'kW',
    basis: 'calculated_duty',
    sourceRef: 'synthetic-fixture://PF-PROT-001/basis/calculated-duty'
  }, {
    dimension: 'power',
    basis: 'rated_duty'
  });
  assert.equal(calculatedVsRated.code, 'BASIS_MISMATCH');
});
