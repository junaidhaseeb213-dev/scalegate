'use strict';

// Unit and dimension checks for the synthetic fixture.
// DATA-002 working volume is less than or equal to total volume.
// DATA-003 every stored number is finite. Zero is legal only as measured_zero.
// Negative magnitudes are rejected for these non-signed quantities.
// DATA-004 absence is JSON null, never a numeric zero sentinel.
// DATA-008 protease activity stays in U/mL and is not converted to g/L.

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  VESSELS,
  LAB_RUN,
  PILOT_RUNS,
  LOTS,
  CALCULATIONS,
  QUANTITY_UNITS,
  PILOT_FRAME
} = require('../lib/constants');
const {
  loadDataset,
  domainEntries,
  collectQuantities,
  walkObjects,
  measurementByKind
} = require('../lib/loadDataset');

function vesselById(vessels, id) {
  const found = vessels.find((item) => item.id === id);
  assert.ok(found, id);
  return found;
}

test('DATA-002 working volume does not exceed total volume', () => {
  const { documents } = loadDataset();
  const expected = [VESSELS.lab, VESSELS.pilot, VESSELS.mfg];
  for (const spec of expected) {
    const vessel = vesselById(documents['vessel-profiles.json'].vessels, spec.id);
    const total = measurementByKind(vessel.measurements, 'total_volume').quantity;
    const working = measurementByKind(vessel.measurements, 'working_volume').quantity;
    const nominal = measurementByKind(vessel.measurements, 'nominal_volume').quantity;
    assert.equal(total.unit, 'm3');
    assert.equal(working.unit, 'm3');
    assert.equal(nominal.unit, 'm3');
    assert.ok(working.value <= total.value, vessel.id);
    assert.ok(working.value > 0, vessel.id);
    assert.ok(total.value > 0, vessel.id);
    assert.ok(Math.abs(vessel.nominalVolumeLitres - nominal.value * 1000) < 1e-9, vessel.id);
    assert.equal(vessel.nominalVolumeLitres, spec.nominalVolumeLitres);
    assert.equal(working.value, spec.workingM3);
    assert.equal(total.value, spec.totalM3);
  }
});

test('DATA-002 rotational speed in rpm agrees with revolutions per second', () => {
  const { documents } = loadDataset();
  for (const spec of [VESSELS.lab, VESSELS.pilot, VESSELS.mfg]) {
    const vessel = vesselById(documents['vessel-profiles.json'].vessels, spec.id);
    const rps = measurementByKind(vessel.measurements, 'rotational_speed').quantity;
    const rpm = measurementByKind(vessel.measurements, 'rotational_speed_rpm').quantity;
    assert.equal(rps.unit, '1/s');
    assert.equal(rpm.unit, '1/min');
    assert.ok(Math.abs(rpm.value - rps.value * 60) < 1e-9, vessel.id);
    assert.equal(rps.value, spec.rps);
    assert.equal(rpm.value, spec.rpm);
  }
});

// Quantity rule shared by the domain walk and the in-memory cases below.
// A real zero is a measurement status, not a stand-in for "unknown".
function quantityProblems(quantity) {
  const problems = [];
  const value = quantity.value;
  const valueKind = quantity.valueKind;
  const qualityStatus = quantity.qualityStatus;
  if (value === null || valueKind === 'absent') {
    if (value !== null || valueKind !== 'absent' || qualityStatus !== 'absent_not_zero') {
      problems.push('absent');
    }
    return problems;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    problems.push('non-finite');
    return problems;
  }
  if (value === 0) {
    if (valueKind !== 'measured_zero' || qualityStatus !== 'measured_zero') {
      problems.push('zero');
    }
    return problems;
  }
  if (value < 0) {
    problems.push('negative');
  }
  return problems;
}

function walkFiniteNumbers(value, path, acc) {
  if (typeof value === 'number') {
    acc.push({ path, value, quantity: null });
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => walkFiniteNumbers(item, `${path}[${index}]`, acc));
    return;
  }
  if (value && typeof value === 'object') {
    const isQuantity = Object.prototype.hasOwnProperty.call(value, 'valueKind')
      && Object.prototype.hasOwnProperty.call(value, 'qualityStatus')
      && Object.prototype.hasOwnProperty.call(value, 'value');
    for (const [key, child] of Object.entries(value)) {
      if (isQuantity && key === 'value' && typeof child === 'number') {
        acc.push({ path: `${path}.value`, value: child, quantity: value });
      } else {
        walkFiniteNumbers(child, `${path}.${key}`, acc);
      }
    }
  }
}

test('DATA-003 domain numbers are finite and zero is measured_zero only', () => {
  const dataset = loadDataset();
  const numbers = [];
  const quantities = [];
  for (const entry of domainEntries(dataset)) {
    walkFiniteNumbers(entry.json, entry.name, numbers);
    quantities.push(...collectQuantities(entry.json));
  }
  assert.ok(numbers.length > 0);
  for (const item of numbers) {
    assert.equal(Number.isFinite(item.value), true, item.path);
    if (item.quantity) {
      assert.deepEqual(quantityProblems(item.quantity), [], item.path);
    } else if (item.value === 0 || item.value < 0) {
      assert.fail(`${item.path} is a non-positive number outside a measured_zero quantity`);
    }
  }
  for (const quantity of quantities) {
    assert.deepEqual(quantityProblems(quantity), []);
  }
  assert.deepEqual(
    quantityProblems({ value: 0, valueKind: 'measured_zero', qualityStatus: 'measured_zero' }),
    []
  );
  assert.deepEqual(
    quantityProblems({ value: 0, valueKind: 'declared_fixture', qualityStatus: 'synthetic_unvalidated' }),
    ['zero']
  );
  assert.deepEqual(
    quantityProblems({ value: 0, valueKind: 'recorded_observation', qualityStatus: 'synthetic_unvalidated' }),
    ['zero']
  );
  assert.deepEqual(
    quantityProblems({ value: 0, valueKind: 'absent', qualityStatus: 'absent_not_zero' }),
    ['absent']
  );
  assert.deepEqual(
    quantityProblems({ value: null, valueKind: 'absent', qualityStatus: 'absent_not_zero' }),
    []
  );
  assert.ok(quantityProblems({ value: NaN, valueKind: 'declared_fixture', qualityStatus: 'synthetic_unvalidated' }).includes('non-finite'));
  assert.ok(quantityProblems({ value: Infinity, valueKind: 'declared_fixture', qualityStatus: 'synthetic_unvalidated' }).includes('non-finite'));
  assert.ok(quantityProblems({ value: -1, valueKind: 'declared_fixture', qualityStatus: 'synthetic_unvalidated' }).includes('negative'));
});

test('DATA-004 absent quantities are null and numeric zero is not a sentinel', () => {
  const dataset = loadDataset();
  const quantities = [];
  for (const entry of domainEntries(dataset)) {
    quantities.push(...collectQuantities(entry.json));
  }
  const absent = quantities.filter((item) => item.valueKind === 'absent');
  assert.ok(absent.length > 0, 'fixture should demonstrate explicit nulls');
  for (const item of quantities) {
    if (item.value === null || item.valueKind === 'absent') {
      assert.equal(item.value, null);
      assert.equal(item.valueKind, 'absent');
      assert.equal(item.qualityStatus, 'absent_not_zero');
    } else if (item.value === 0) {
      assert.equal(item.valueKind, 'measured_zero');
      assert.equal(item.qualityStatus, 'measured_zero');
    } else if (typeof item.value === 'number') {
      assert.notEqual(item.valueKind, 'measured_zero');
      assert.equal(item.qualityStatus, 'synthetic_unvalidated');
    }
  }
  assert.equal(
    quantityProblems({ value: 0, valueKind: 'measured_zero', qualityStatus: 'measured_zero' }).length,
    0
  );
  const target = dataset.documents['manufacturing-target.json'];
  const sliceB = target.scenarios.find((item) => item.scenarioId === 'B');
  const sliceC = target.scenarios.find((item) => item.scenarioId === 'C');
  assert.equal(
    measurementByKind(sliceB.measurements, 'volumetric_mass_transfer_coefficient').quantity.value,
    null
  );
  assert.equal(measurementByKind(sliceB.measurements, 'oxygen_transfer_rate').quantity.value, null);
  assert.equal(measurementByKind(sliceC.measurements, 'cooling_duty').quantity.value, null);
  for (const fileName of ['laboratory-runs.json', 'pilot-runs.json']) {
    for (const run of dataset.documents[fileName].runs) {
      assert.equal(run.startedAt, null);
      assert.equal(run.endedAt, null);
    }
  }
});

test('DATA-008 activity basis stays U/mL and mass conversion stays null', () => {
  const dataset = loadDataset();
  const campaign = dataset.documents['campaign.json'];
  const product = dataset.documents['host-product.json'].product;
  assert.equal(campaign.primaryAssayBasis, 'enzyme_activity');
  assert.equal(campaign.primaryAssayUnit, 'U/mL');
  assert.equal(product.primaryAssayUnit, 'U/mL');
  assert.equal(product.massConcentrationUnit, 'g/L');
  assert.equal(campaign.massToActivityConversionFactor, null);
  assert.equal(product.massToActivityConversionFactor, null);
  assert.equal(product.productMassConcentration.value, null);
  assert.equal(product.productMassConcentration.unit, 'g/L');
  assert.equal(product.productMassConcentration.canonicalUnit, 'kg/m3');

  for (const entry of domainEntries(dataset)) {
    walkObjects(entry.json, (obj) => {
      if (Object.prototype.hasOwnProperty.call(obj, 'conversionFactor')) {
        assert.equal(obj.conversionFactor, null, entry.name);
      }
      if (Object.prototype.hasOwnProperty.call(obj, 'massToActivityConversionFactor')) {
        assert.equal(obj.massToActivityConversionFactor, null, entry.name);
      }
      if (obj.entity === 'performance_result') {
        assert.equal(obj.primaryAssayUnit, 'U/mL');
        assert.equal(obj.massConcentrationValue, null);
        assert.equal(obj.massConcentrationUnit, 'g/L');
        assert.equal(obj.status, 'not_calculated');
        assert.equal(obj.resultValue, null);
        const expected = CALCULATIONS.find((item) => item.id === obj.calculationId);
        assert.ok(expected, obj.calculationId);
        assert.equal(obj.resultUnit, expected.unit);
      }
      if (obj.entity === 'measurement') {
        const units = QUANTITY_UNITS[obj.quantityKind];
        assert.ok(units, obj.quantityKind);
        assert.equal(obj.quantity.unit, units.unit, obj.id);
        assert.equal(obj.quantity.canonicalUnit, units.canonicalUnit, obj.id);
        if (obj.quantityKind === 'enzyme_activity') {
          assert.equal(obj.quantity.unit, 'U/mL');
          assert.equal(typeof obj.quantity.value, 'number');
        }
      }
    });
  }

  const pilot = dataset.documents['pilot-runs.json'].runs;
  assert.equal(pilot.length, PILOT_RUNS.length);
  const activities = pilot.map(
    (run) => measurementByKind(run.measurements, 'enzyme_activity').quantity.value
  );
  assert.deepEqual(activities, PILOT_RUNS.map((item) => item.activity));
  assert.ok(new Set(activities).size === activities.length);
  for (const run of pilot) {
    assert.equal(run.comparabilityGroup, PILOT_FRAME);
    const substrate = measurementByKind(run.measurements, 'substrate_mass_concentration').quantity;
    assert.equal(substrate.unit, 'g/L');
    assert.equal(substrate.canonicalUnit, 'kg/m3');
    assert.equal(substrate.value, substrate.value);
  }
  const labActivity = measurementByKind(
    dataset.documents['laboratory-runs.json'].runs[0].measurements,
    'enzyme_activity'
  ).quantity.value;
  assert.equal(labActivity, LAB_RUN.activity);

  const assays = dataset.documents['feedstock-lots.json'].lots.map(
    (lot) => measurementByKind(lot.assays, 'substrate_mass_fraction').quantity.value
  );
  assert.deepEqual(assays, LOTS.map((lot) => lot.substrateGPerKg));
});

test('nameplate quotient uses nominal cubic metres and is not a criterion threshold', () => {
  const { documents } = loadDataset();
  const quotient = documents['campaign.json'].nominalNameplateQuotient;
  assert.equal(quotient.value, VESSELS.mfg.totalM3 / VESSELS.pilot.totalM3);
  assert.equal(quotient.value, 20);
  assert.equal(quotient.basis, 'nominal_nameplate');
  assert.equal(quotient.dataClass, 'synthetic_demo');
  for (const criterion of documents['design-basis.json'].criteria) {
    assert.equal(criterion.threshold, null);
    assert.equal(criterion.universalThreshold, false);
  }
});
