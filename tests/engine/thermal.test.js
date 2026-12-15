'use strict';

// THERM-01.
// Rated cooling slots stay evidence. U*A*delta_T_lm is the only model duty.

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadDataset, SCHEMA_DIR } = require('../lib/loadDataset');
const { validateAgainstFile } = require('../lib/schemaValidator');

function quantity(value, unit, extra = {}) {
  return {
    value,
    unit,
    sourceRef: extra.sourceRef || 'synthetic-fixture://PF-PROT-001/thermal/input',
    ...extra
  };
}

function duty(value, role) {
  return quantity(value, 'W', {
    basis: role,
    quantityKind: role,
    equipmentId: 'VES-DEMO',
    phase: 'production',
    dutyDefinition: 'cooling',
    sourceRef: `synthetic-fixture://PF-PROT-001/thermal/${role}`
  });
}

test('THERM-T1 through THERM-T5 keep model duty, rated evidence, and the descriptive difference apart', async () => {
  const { evaluateHeatRemovalComparison } = await import('../../src/engine/thermal.js');
  const { inspectFormula } = await import('../../src/engine/registry.js');

  const direct = {
    overall_heat_transfer_coefficient: quantity(100, 'W/(m2*K)', { sourceRef: 'synthetic-fixture://PF-PROT-001/thermal/u' }),
    heat_transfer_area: quantity(2, 'm2', { sourceRef: 'synthetic-fixture://PF-PROT-001/thermal/area' }),
    delta_T_lm: quantity(5, 'delta_K', { sourceRef: 'synthetic-fixture://PF-PROT-001/thermal/lmtd' })
  };
  const before = JSON.stringify(direct);
  const t1 = evaluateHeatRemovalComparison(direct, 'THERM-T1');
  assert.equal(JSON.stringify(direct), before);
  assert.equal(t1.modelDuty.status, 'calculated');
  assert.equal(t1.modelDuty.value, 1000);
  assert.equal(t1.modelDuty.canonicalUnit, 'W');
  assert.match(t1.modelDuty.limitations.join(' '), /not a rated cooling duty/);
  assert.equal(t1.documentedCapacity, null);
  assert.equal(inspectFormula('heat_removal_comparison', direct, 'THERM-T1').value, 1000);

  const equalEnds = {
    overall_heat_transfer_coefficient: direct.overall_heat_transfer_coefficient,
    heat_transfer_area: direct.heat_transfer_area,
    delta_T_1: quantity(5, 'delta_C'),
    delta_T_2: quantity(5, 'delta_C'),
    exchanger_configuration: 'countercurrent'
  };
  const t2 = evaluateHeatRemovalComparison(equalEnds, 'THERM-T2');
  assert.equal(t2.modelDuty.status, 'calculated');
  assert.equal(t2.modelDuty.value, 1000);
  assert.equal(t2.modelDuty.inputs.normalized.find((item) => item.key === 'delta_T_lm').value, 5);
  assert.equal(t2.modelDuty.inputs.normalized.find((item) => item.key === 'delta_T_lm').unit, 'delta_K');
  assert.match(t2.modelDuty.assumptions.join(' '), /0\/0 logarithm is not evaluated/);

  const unequal = evaluateHeatRemovalComparison({
    ...equalEnds,
    delta_T_1: quantity(10, 'delta_K'),
    delta_T_2: quantity(5, 'delta_K')
  }, 'THERM-unequal');
  assert.equal(unequal.modelDuty.status, 'calculated');
  assert.equal(unequal.modelDuty.value, 100 * 2 * (5 / Math.log(2)));

  const compared = evaluateHeatRemovalComparison({
    rated_duty: duty(1000, 'rated_duty'),
    process_demand: duty(1200, 'process_demand')
  }, 'THERM-T3');
  assert.equal(compared.thermalDifference.status, 'calculated');
  assert.equal(compared.thermalDifference.value, -200);
  assert.equal(compared.thermalDifference.canonicalUnit, 'W');
  assert.match(compared.thermalDifference.limitations.join(' '), /not a validated safety margin or a cooling approval/);
  assert.match(compared.thermalDifference.assumptions.join(' '), /descriptive_thermal_difference/);
  assert.equal(compared.modelDuty.value, null);
  assert.equal(compared.documentedCapacity.formulaCalculated, false);
  assert.equal(compared.documentedCapacity.value, 1000);

  const ratedOnly = evaluateHeatRemovalComparison({
    rated_duty: duty(1000, 'rated_duty'),
    process_demand: null
  }, 'THERM-T4');
  assert.equal(ratedOnly.documentedCapacity.formulaCalculated, false);
  assert.equal(ratedOnly.documentedCapacity.dutyRole, 'rated_duty');
  assert.equal(ratedOnly.documentedCapacity.value, 1000);
  assert.equal(ratedOnly.documentedCapacity.canonicalUnit, 'W');
  assert.equal(ratedOnly.thermalDifference.status, 'missing_inputs');
  assert.equal(ratedOnly.thermalDifference.value, null);
  assert.ok(ratedOnly.thermalDifference.diagnosticCodes.includes('MISSING_INPUT:process_demand'));
  assert.equal(ratedOnly.modelDuty.value, null);
  assert.notEqual(ratedOnly.modelDuty.value, ratedOnly.documentedCapacity.value);

  const crossed = evaluateHeatRemovalComparison({
    ...equalEnds,
    delta_T_1: quantity(5, 'delta_K'),
    delta_T_2: quantity(-2, 'delta_K')
  }, 'THERM-T5-cross');
  assert.equal(crossed.modelDuty.status, 'invalid_inputs');
  assert.equal(crossed.modelDuty.value, null);
  assert.ok(crossed.modelDuty.diagnosticCodes.includes('TEMPERATURE_CROSS'));

  const zeroEnd = evaluateHeatRemovalComparison({
    ...equalEnds,
    delta_T_1: quantity(0, 'delta_K'),
    delta_T_2: quantity(5, 'delta_K')
  }, 'THERM-T5-zero');
  assert.equal(zeroEnd.modelDuty.status, 'invalid_inputs');
  assert.equal(zeroEnd.modelDuty.value, null);

  const unsupported = evaluateHeatRemovalComparison({
    ...equalEnds,
    exchanger_configuration: 'crossflow'
  }, 'THERM-T5-config');
  assert.equal(unsupported.modelDuty.status, 'incompatible_basis');
  assert.equal(unsupported.modelDuty.value, null);
  assert.ok(unsupported.modelDuty.diagnosticCodes.includes('UNSUPPORTED_EXCHANGER_CONFIGURATION'));
  assert.equal(JSON.stringify(unsupported.modelDuty).includes('1000'), false);

  for (const item of [t1.modelDuty, t2.modelDuty, compared.thermalDifference]) {
    const errors = validateAgainstFile(path.join(SCHEMA_DIR, 'engine-result.schema.json'), item);
    assert.deepEqual(errors, [], errors.join('\n'));
  }
});

test('S1 cooling slots stay reported evidence and THERM-01 stays missing', async () => {
  const { evaluateThermalEvidence, evaluateHeatRemovalComparison } = await import('../../src/engine/thermal.js');
  const source = fs.readFileSync(path.join('src', 'engine', 'thermal.js'), 'utf8');
  assert.equal(source.includes('expected-findings'), false);
  const documents = loadDataset().documents;
  const vessels = documents['vessel-profiles.json'].vessels;
  const expectedVessels = {
    'VES-LAB-005L': 200,
    'VES-PILOT-500L': 4000
  };
  for (const [vesselId, coolingW] of Object.entries(expectedVessels)) {
    const vessel = vessels.find((item) => item.id === vesselId);
    const before = JSON.stringify(vessel);
    const result = evaluateThermalEvidence(vessel, vesselId);
    assert.equal(JSON.stringify(vessel), before);
    assert.equal(result.modelDuty.status, 'missing_inputs');
    assert.equal(result.modelDuty.value, null);
    assert.equal(result.thermalDifference.status, 'missing_inputs');
    assert.equal(result.thermalDifference.value, null);
    assert.equal(result.documentedCapacity.formulaCalculated, false);
    assert.equal(result.documentedCapacity.value, coolingW);
    assert.equal(result.documentedCapacity.basis, 'vessel_duty');
    assert.equal(result.documentedCapacity.sourceRef, `synthetic-fixture://PF-PROT-001/MEAS-${vesselId}-cooling_duty`);
    assert.notEqual(result.modelDuty.value, coolingW);
  }

  const slices = documents['manufacturing-target.json'].scenarios;
  const expectedSlices = { A: 70000, B: 70000, C: null };
  for (const slice of slices) {
    const result = evaluateThermalEvidence(slice, slice.id);
    assert.equal(result.modelDuty.status, 'missing_inputs');
    assert.equal(result.modelDuty.value, null);
    assert.equal(result.thermalDifference.value, null);
    assert.equal(result.documentedCapacity.formulaCalculated, false);
    assert.equal(result.documentedCapacity.value, expectedSlices[slice.scenarioId]);
    if (slice.scenarioId === 'C') {
      assert.equal(result.documentedCapacity.value, null);
      assert.equal(JSON.stringify(result).includes('10000'), false);
    }
  }

  const inferred = evaluateHeatRemovalComparison({
    working_volume: quantity(10, 'm3'),
    oxygen_uptake_rate: quantity(0.007, 'mol/m3/s'),
    metabolic_heat_coefficient: quantity(460, 'kJ/mol')
  }, 'THERM-no-inference');
  assert.equal(inferred.modelDuty.status, 'missing_inputs');
  assert.equal(inferred.modelDuty.value, null);
  assert.equal(inferred.thermalDifference.value, null);
});
