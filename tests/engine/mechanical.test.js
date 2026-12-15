'use strict';

// MECH-01 and MECH-02.
// These tests calculate shaft power density and tip speed.
// They do not read expected-findings.json.

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadDataset, SCHEMA_DIR } = require('../lib/loadDataset');
const { validateAgainstFile } = require('../lib/schemaValidator');

const POWER_REF = 'synthetic-fixture://PF-PROT-001/mech/shaft-power';
const VOLUME_REF = 'synthetic-fixture://PF-PROT-001/mech/working-volume';
const DIAMETER_REF = 'synthetic-fixture://PF-PROT-001/mech/impeller-diameter';
const SPEED_REF = 'synthetic-fixture://PF-PROT-001/mech/rotational-speed';

function powerInput(value, basis, extra = {}) {
  return {
    value,
    unit: 'W',
    basis,
    quantityKind: basis === 'shaft_power' ? 'impeller_power' : basis,
    sourceRef: POWER_REF,
    ...extra
  };
}

function volumeInput(value, basis = 'working_volume') {
  return {
    value,
    unit: 'm3',
    basis,
    quantityKind: basis,
    sourceRef: VOLUME_REF
  };
}

test('MECH-T1 through MECH-T5 and multi-impeller selection', async () => {
  const { evaluateSpecificPowerInput, evaluateImpellerTipSpeed } = await import('../../src/engine/mechanical.js');
  const { inspectFormula } = await import('../../src/engine/registry.js');

  const direct = {
    impeller_power: powerInput(100, 'shaft_power'),
    working_volume: volumeInput(0.1)
  };
  const before = JSON.stringify(direct);
  const t1 = evaluateSpecificPowerInput(direct, 'MECH-T1');
  assert.equal(JSON.stringify(direct), before);
  assert.equal(t1.status, 'calculated');
  assert.equal(t1.value, 1000);
  assert.equal(t1.canonicalUnit, 'W/m3');
  assert.equal(t1.dataClass, 'synthetic_demo');
  assert.deepEqual(t1.sourceRefs, [POWER_REF, VOLUME_REF]);
  assert.match(t1.limitations.join(' '), /descriptor_only/);
  assert.equal(inspectFormula('specific_power_input', direct, 'MECH-T1').value, 1000);

  const tipInputs = {
    impeller_diameter: { value: 0.1, unit: 'm', basis: 'primary_impeller', sourceRef: DIAMETER_REF },
    rotational_speed: { value: 120, unit: 'rpm', basis: 'rotational_speed', sourceRef: SPEED_REF }
  };
  const t2 = evaluateImpellerTipSpeed(tipInputs, 'MECH-T2');
  assert.equal(t2.status, 'calculated');
  assert.equal(t2.value, 0.6283185307179586);
  assert.equal(t2.value, Math.PI * 0.1 * 2);
  assert.equal(t2.canonicalUnit, 'm/s');
  assert.equal(t2.inputs.normalized.find((item) => item.key === 'rotational_speed').value, 2);
  assert.equal(t2.inputs.normalized.find((item) => item.key === 'rotational_speed').unit, '1/s');
  assert.match(t2.limitations.join(' '), /kinematic descriptor/);
  assert.equal(inspectFormula('impeller_tip_speed', tipInputs, 'MECH-T2').value, t2.value);

  const t3 = evaluateSpecificPowerInput({
    impeller_power: powerInput(100, 'nameplate_power'),
    working_volume: volumeInput(0.1)
  }, 'MECH-T3');
  assert.equal(t3.status, 'incompatible_basis');
  assert.equal(t3.value, null);
  assert.ok(t3.diagnosticCodes.includes('BASIS_MISMATCH'));
  assert.equal(Object.hasOwn(t3, 'normalizedValue'), false);

  const rated = evaluateSpecificPowerInput({
    impeller_power: powerInput(100, 'rated_electrical_power'),
    working_volume: volumeInput(0.1)
  }, 'MECH-T3-rated');
  assert.equal(rated.status, 'incompatible_basis');
  assert.equal(rated.value, null);

  const nominal = evaluateSpecificPowerInput({
    impeller_power: powerInput(100, 'shaft_power'),
    working_volume: volumeInput(0.1, 'nominal_volume')
  }, 'MECH-nominal');
  assert.equal(nominal.status, 'incompatible_basis');
  assert.equal(nominal.value, null);

  const gassed = evaluateSpecificPowerInput({
    impeller_power: powerInput(100, 'gassed_power'),
    working_volume: volumeInput(0.1)
  }, 'MECH-gassed');
  assert.equal(gassed.status, 'incompatible_basis');
  assert.equal(gassed.value, null);

  const missingVolume = evaluateSpecificPowerInput({
    impeller_power: powerInput(100, 'shaft_power'),
    working_volume: { value: null, unit: 'm3', basis: 'working_volume', quantityKind: 'working_volume', valueKind: 'absent', sourceRef: VOLUME_REF }
  }, 'MECH-T4-null');
  assert.equal(missingVolume.status, 'missing_inputs');
  assert.equal(missingVolume.value, null);
  assert.ok(missingVolume.diagnosticCodes.includes('MISSING_INPUT:working_volume'));

  const zeroVolume = evaluateSpecificPowerInput({
    impeller_power: powerInput(100, 'shaft_power'),
    working_volume: volumeInput(0)
  }, 'MECH-T4-zero');
  assert.equal(zeroVolume.status, 'invalid_inputs');
  assert.equal(zeroVolume.value, null);
  assert.ok(zeroVolume.diagnosticCodes.includes('INVALID_INPUT:working_volume'));

  const measuredZero = evaluateSpecificPowerInput({
    impeller_power: powerInput(0, 'shaft_power', { valueKind: 'measured_zero', qualityStatus: 'measured_zero' }),
    working_volume: volumeInput(0.1)
  }, 'MECH-T5');
  assert.equal(measuredZero.status, 'calculated');
  assert.equal(measuredZero.value, 0);
  assert.equal(measuredZero.canonicalUnit, 'W/m3');

  const ambiguous = evaluateImpellerTipSpeed({
    rotational_speed: { value: 2, unit: '1/s', basis: 'rotational_speed', sourceRef: SPEED_REF },
    impellers: [
      { impellerId: 'IMP-A', impeller_diameter: { value: 0.1, unit: 'm', basis: 'primary_impeller', sourceRef: DIAMETER_REF } },
      { impellerId: 'IMP-B', impeller_diameter: { value: 0.2, unit: 'm', basis: 'primary_impeller', sourceRef: 'synthetic-fixture://PF-PROT-001/mech/impeller-b' } }
    ]
  }, 'MECH-ambiguous');
  assert.equal(ambiguous.status, 'invalid_inputs');
  assert.equal(ambiguous.value, null);
  assert.ok(ambiguous.diagnosticCodes.includes('AMBIGUOUS_IMPELLER_SELECTION'));
  assert.notEqual(ambiguous.value, Math.PI * 0.15 * 2);
  assert.notEqual(ambiguous.value, Math.PI * 0.1 * 2);

  const selected = evaluateImpellerTipSpeed({
    impellerId: 'IMP-A',
    rotational_speed: { value: 2, unit: '1/s', basis: 'rotational_speed', sourceRef: SPEED_REF },
    impellers: [
      { impellerId: 'IMP-A', impeller_diameter: { value: 0.1, unit: 'm', basis: 'primary_impeller', sourceRef: DIAMETER_REF } },
      { impellerId: 'IMP-B', impeller_diameter: { value: 0.2, unit: 'm', basis: 'primary_impeller', sourceRef: 'synthetic-fixture://PF-PROT-001/mech/impeller-b' } }
    ]
  }, 'MECH-selected');
  assert.equal(selected.status, 'calculated');
  assert.equal(selected.value, Math.PI * 0.1 * 2);
  assert.notEqual(selected.value, Math.PI * 0.15 * 2);

  const schemaErrors = validateAgainstFile(path.join(SCHEMA_DIR, 'engine-result.schema.json'), t1);
  assert.deepEqual(schemaErrors, []);
  const tipErrors = validateAgainstFile(path.join(SCHEMA_DIR, 'engine-result.schema.json'), t2);
  assert.deepEqual(tipErrors, [], tipErrors.join('\n'));
});

test('S1 vessels produce deterministic mechanical results without the oracle file', async () => {
  const { evaluateVesselMechanics, evaluateSpecificPowerInput } = await import('../../src/engine/mechanical.js');
  const source = fs.readFileSync(path.join('src', 'engine', 'mechanical.js'), 'utf8');
  assert.equal(source.includes('expected-findings'), false);

  const vessels = loadDataset().documents['vessel-profiles.json'].vessels;
  const expected = {
    'VES-LAB-005L': { power: 15 / 0.003, tip: Math.PI * 0.05 * 5 },
    'VES-PILOT-500L': { power: 400 / 0.35, tip: Math.PI * 0.18 * 3 },
    'VES-MFG-10000L': { power: 15000 / 7, tip: Math.PI * 0.6 * 1.5 }
  };
  assert.equal(vessels.map((vessel) => vessel.id).filter((id) => expected[id]).length, 3);

  for (const vessel of vessels) {
    if (!expected[vessel.id]) {
      continue;
    }
    const before = JSON.stringify(vessel);
    const result = evaluateVesselMechanics(vessel);
    assert.equal(JSON.stringify(vessel), before);
    assert.equal(result.specificPower.status, 'calculated', vessel.id);
    assert.equal(result.specificPower.value, expected[vessel.id].power, vessel.id);
    assert.equal(result.specificPower.canonicalUnit, 'W/m3');
    assert.equal(result.tipSpeed.status, 'calculated', vessel.id);
    assert.equal(result.tipSpeed.value, expected[vessel.id].tip, vessel.id);
    assert.equal(result.tipSpeed.canonicalUnit, 'm/s');
    for (const item of [result.specificPower, result.tipSpeed]) {
      assert.ok(item.sourceRefs.length > 0, vessel.id);
      assert.ok(item.sourceRefs.every((ref) => ref.startsWith('synthetic-fixture://PF-PROT-001/MEAS-' + vessel.id)));
      assert.equal(JSON.stringify(item).includes('expected-findings'), false);
      assert.equal(JSON.stringify(item).includes('READY_FOR_ENGINEERING_REVIEW'), false);
      const errors = validateAgainstFile(path.join(SCHEMA_DIR, 'engine-result.schema.json'), item);
      assert.deepEqual(errors, [], errors.join('\n'));
    }
    assert.ok(result.specificPower.sourceRefs.includes(`synthetic-fixture://PF-PROT-001/MEAS-${vessel.id}-impeller_power`));
    assert.ok(result.specificPower.sourceRefs.includes(`synthetic-fixture://PF-PROT-001/MEAS-${vessel.id}-working_volume`));
    assert.ok(result.tipSpeed.sourceRefs.includes(`synthetic-fixture://PF-PROT-001/MEAS-${vessel.id}-impeller_diameter`));
    assert.ok(result.tipSpeed.sourceRefs.includes(`synthetic-fixture://PF-PROT-001/MEAS-${vessel.id}-rotational_speed`));
    assert.equal(result.tipSpeed.inputs.normalized.find((item) => item.key === 'rotational_speed').unit, '1/s');
    const rpm = vessel.measurements.find((item) => item.quantityKind === 'rotational_speed_rpm');
    assert.notEqual(result.tipSpeed.value, Math.PI * vessel.measurements.find((item) => item.quantityKind === 'impeller_diameter').quantity.value * rpm.quantity.value);

    const estimate = evaluateSpecificPowerInput({
      calculationPath: 'ungassed_correlation',
      impeller_power: result.specificPower.inputs.original.find((item) => item.key === 'impeller_power'),
      power_number: { value: null, unit: '1', basis: 'power_number', valueKind: 'absent', sourceRef: `synthetic-fixture://PF-PROT-001/MEAS-${vessel.id}-power_number` },
      fluid_density: { value: null, unit: 'kg/m3', basis: 'fluid_density', valueKind: 'absent', sourceRef: `synthetic-fixture://PF-PROT-001/MEAS-${vessel.id}-fluid_density` },
      rotational_speed: { value: 1, unit: '1/s' },
      impeller_diameter: { value: 1, unit: 'm' },
      working_volume: volumeInput(1)
    }, vessel.id);
    assert.equal(estimate.status, 'missing_inputs');
    assert.equal(estimate.value, null);
    assert.ok(estimate.diagnosticCodes.includes('MISSING_INPUT:power_number'));
    assert.ok(estimate.diagnosticCodes.includes('MISSING_INPUT:fluid_density'));
    assert.notEqual(estimate.value, result.specificPower.value);
  }
});
