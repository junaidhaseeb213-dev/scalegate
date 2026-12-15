'use strict';

// BIO-01, BIO-02, and BIO-03.
// Endpoint observations stay observations. Clocks and substrate consumed are not invented.

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadDataset, SCHEMA_DIR } = require('../lib/loadDataset');
const { validateAgainstFile } = require('../lib/schemaValidator');

function activity(value, ref) {
  return {
    value,
    unit: 'U/mL',
    basis: 'enzyme_activity',
    quantityKind: 'enzyme_activity',
    sourceRef: ref
  };
}

function workingVolume(value, unit, basis = 'working_volume') {
  return {
    value,
    unit,
    basis,
    quantityKind: basis,
    sourceRef: 'synthetic-fixture://PF-PROT-001/bio/working-volume'
  };
}

function cohortRun(runId, value, extra = {}) {
  return {
    runId,
    value,
    unit: 'U/mL',
    assayUnit: 'U/mL',
    analyticalMethod: 'broth_supernatant_endpoint',
    operatingMode: 'comparable_pilot',
    groupingValue: 'FS-LOT-DEMO-001',
    independent: true,
    sourceRef: `synthetic-fixture://PF-PROT-001/bio/${runId}`,
    ...extra
  };
}

function cohort(runs, extra = {}) {
  return {
    populationId: 'FS-LOT-DEMO-001',
    statisticId: 'endpoint_enzyme_activity',
    analyticalMethod: 'broth_supernatant_endpoint',
    operatingMode: 'comparable_pilot',
    groupingKey: 'feedstockLotId',
    groupingValue: 'FS-LOT-DEMO-001',
    runs,
    ...extra
  };
}

test('BIO-T1 through BIO-T7 keep assay, inventory, yield, and cohort statistics apart', async () => {
  const {
    evaluateBatchVariability,
    evaluateFermentationYield,
    evaluateVolumetricProductivity
  } = await import('../../src/engine/performance.js');
  const { inspectFormula } = await import('../../src/engine/registry.js');

  const changeInputs = {
    initial_activity: activity(2, 'synthetic-fixture://PF-PROT-001/bio/ai'),
    final_activity: activity(6, 'synthetic-fixture://PF-PROT-001/bio/af'),
    delta_t: { value: 2, unit: 'h', sourceRef: 'synthetic-fixture://PF-PROT-001/bio/delta-t' }
  };
  const before = JSON.stringify(changeInputs);
  const t1 = evaluateVolumetricProductivity(changeInputs, 'BIO-T1');
  assert.equal(JSON.stringify(changeInputs), before);
  assert.equal(t1.concentrationChangeRate.status, 'calculated');
  assert.equal(t1.concentrationChangeRate.value, 555.5555555555555);
  assert.equal(t1.concentrationChangeRate.value, 2 * (1e6 / 3600));
  assert.equal(t1.concentrationChangeRate.canonicalUnit, 'U/(m3*s)');
  assert.match(t1.concentrationChangeRate.limitations.join(' '), /concentration_change_rate/);
  assert.match(t1.concentrationChangeRate.limitations.join(' '), /not a true volumetric production rate in variable volume/);
  assert.equal(t1.formationRate.status, 'missing_inputs');
  assert.equal(t1.formationRate.value, null);
  assert.equal(t1.netInventoryChange.value, null);
  assert.equal(inspectFormula('volumetric_productivity', changeInputs, 'BIO-T1').value, t1.concentrationChangeRate.value);

  const inventoryInputs = {
    ...changeInputs,
    initial_working_volume: workingVolume(100, 'mL'),
    final_working_volume: workingVolume(200, 'mL')
  };
  const t2 = evaluateVolumetricProductivity(inventoryInputs, 'BIO-T2');
  assert.equal(t2.netInventoryChange.status, 'calculated');
  assert.equal(t2.netInventoryChange.value, 1000);
  assert.equal(t2.netInventoryChange.canonicalUnit, 'U');
  assert.equal(t2.netAccumulationRate.status, 'calculated');
  assert.equal(t2.netAccumulationRate.value, 0.1388888888888889);
  assert.equal(t2.netAccumulationRate.value, 500 / 3600);
  assert.equal(t2.netAccumulationRate.canonicalUnit, 'U/s');
  assert.equal(t2.netAccumulationRate.value * 3600, 500);
  assert.equal(t2.formationRate.value, null);

  const nominal = evaluateVolumetricProductivity({
    ...inventoryInputs,
    initial_working_volume: workingVolume(100, 'mL', 'nominal_volume'),
    final_working_volume: workingVolume(200, 'mL', 'nominal_volume')
  }, 'BIO-nominal');
  assert.equal(nominal.netInventoryChange.status, 'incompatible_basis');
  assert.equal(nominal.netInventoryChange.value, null);

  const yieldInputs = {
    activity_numerator: {
      value: 1000,
      unit: 'U',
      basis: 'net_inventory_accumulation',
      sourceRef: 'synthetic-fixture://PF-PROT-001/bio/numerator'
    },
    substrate_consumed: {
      value: 10,
      unit: 'g',
      basis: 'substrate_consumed',
      substrateIdentity: 'demo-substrate',
      sourceRef: 'synthetic-fixture://PF-PROT-001/bio/substrate-consumed'
    }
  };
  const t3 = evaluateFermentationYield(yieldInputs, 'BIO-T3');
  assert.equal(t3.status, 'calculated');
  assert.equal(t3.value, 100000);
  assert.equal(t3.value / 1000, 100);
  assert.equal(t3.canonicalUnit, 'U/kg');
  assert.match(t3.assumptions.join(' '), /net_inventory_accumulation/);
  assert.match(t3.limitations.join(' '), /not a mass yield/);

  const fedOnly = evaluateFermentationYield({
    activity_numerator: yieldInputs.activity_numerator,
    substrate_fed: { value: 10, unit: 'g', basis: 'substrate_mass', sourceRef: 'synthetic-fixture://PF-PROT-001/bio/substrate-fed' }
  }, 'BIO-T4');
  assert.equal(fedOnly.status, 'missing_inputs');
  assert.equal(fedOnly.value, null);
  assert.ok(fedOnly.diagnosticCodes.includes('MISSING_INPUT:substrate_consumed'));

  const zeroConsumed = evaluateFermentationYield({
    activity_numerator: yieldInputs.activity_numerator,
    substrate_consumed: { value: 0, unit: 'g', basis: 'substrate_consumed' }
  }, 'BIO-zero');
  assert.equal(zeroConsumed.status, 'invalid_inputs');
  assert.equal(zeroConsumed.value, null);

  const stats = evaluateBatchVariability({
    cohort: cohort([
      cohortRun('RUN-A', 2),
      cohortRun('RUN-B', 4),
      cohortRun('RUN-C', 6)
    ])
  }, 'BIO-T5');
  assert.equal(stats.n, 3);
  assert.equal(stats.mean.value, 4e6);
  assert.equal(stats.mean.canonicalUnit, 'U/m3');
  assert.equal(stats.standardDeviation.value, 2e6);
  assert.equal(stats.coefficientOfVariationPercent.value, 50);
  assert.equal(stats.coefficientOfVariationPercent.canonicalUnit, '%');
  assert.match(stats.coefficientOfVariationPercent.limitations.join(' '), /not an acceptable-variability pass\/fail threshold/);

  const single = evaluateBatchVariability({
    cohort: cohort([cohortRun('RUN-ONLY', 4)])
  }, 'BIO-T6-single');
  assert.equal(single.n, 1);
  assert.equal(single.standardDeviation, null);
  assert.equal(single.coefficientOfVariationPercent, null);
  assert.ok(single.result.diagnosticCodes.includes('N_TOO_SMALL'));

  const unmatched = evaluateBatchVariability({
    cohort: cohort([
      cohortRun('RUN-A', 2),
      cohortRun('RUN-B', 4),
      cohortRun('RUN-C', 6),
      cohortRun('RUN-OTHER', 9, { analyticalMethod: 'different_method' }),
      cohortRun('RUN-A-ALIQUOT', 2, { independent: false, aliquotOf: 'RUN-A' })
    ])
  }, 'BIO-T6-exclude');
  assert.equal(unmatched.n, 3);
  assert.equal(unmatched.mean.value, 4e6);
  assert.ok(unmatched.excluded.some((item) => item.runId === 'RUN-OTHER' && item.reason.includes('analytical_method')));
  assert.ok(unmatched.excluded.some((item) => item.reason === 'repeated_aliquot_does_not_increase_n'));

  const nearZero = evaluateBatchVariability({
    cohort: cohort([
      cohortRun('RUN-Z1', 0.001),
      cohortRun('RUN-Z2', 0.002)
    ], { nearZeroThreshold: { value: 1, unit: 'U/mL' } })
  }, 'BIO-T6-near-zero');
  assert.equal(nearZero.standardDeviation.status, 'calculated');
  assert.equal(nearZero.coefficientOfVariationPercent.status, 'invalid_inputs');
  assert.equal(nearZero.coefficientOfVariationPercent.value, null);
  assert.ok(nearZero.coefficientOfVariationPercent.diagnosticCodes.includes('CV_BLOCKED_NEAR_ZERO_MEAN'));

  const massAttempt = {
    ...changeInputs,
    requestedOutput: 'g/L'
  };
  const t7 = evaluateVolumetricProductivity(massAttempt, 'BIO-T7');
  assert.equal(t7.massConversion.status, 'incompatible_basis');
  assert.equal(t7.massConversion.value, null);
  assert.ok(t7.massConversion.diagnosticCodes.includes('ASSAY_CONVERSION_BLOCKED'));
  assert.equal(inspectFormula('volumetric_productivity', massAttempt, 'BIO-T7').value, null);

  for (const item of [t1.concentrationChangeRate, t2.netInventoryChange, t2.netAccumulationRate, t3, stats.mean, stats.coefficientOfVariationPercent]) {
    const errors = validateAgainstFile(path.join(SCHEMA_DIR, 'engine-result.schema.json'), item);
    assert.deepEqual(errors, [], errors.join('\n'));
  }
});

test('S1 pilot endpoints stay observations until an explicit cohort is supplied', async () => {
  const { evaluateBatchVariability, evaluateRunPerformance } = await import('../../src/engine/performance.js');
  const source = fs.readFileSync(path.join('src', 'engine', 'performance.js'), 'utf8');
  assert.equal(source.includes('expected-findings'), false);
  const runs = loadDataset().documents['pilot-runs.json'].runs;
  const expected = { 'RUN-PILOT-001': 120, 'RUN-PILOT-002': 150, 'RUN-PILOT-003': 135 };
  assert.equal(runs.length, 3);

  for (const run of runs) {
    const before = JSON.stringify(run);
    const result = evaluateRunPerformance(run);
    assert.equal(JSON.stringify(run), before);
    assert.equal(result.endpointObservation.value, expected[run.id]);
    assert.equal(result.endpointObservation.unit, 'U/mL');
    assert.equal(result.endpointObservation.sourceRef, `synthetic-fixture://PF-PROT-001/MEAS-${run.id}-enzyme_activity`);
    assert.equal(run.startedAt, null);
    assert.equal(run.endedAt, null);
    assert.equal(result.volumetricProductivity.status, 'missing_inputs');
    assert.equal(result.volumetricProductivity.value, null);
    assert.equal(result.fermentationYield.status, 'missing_inputs');
    assert.equal(result.fermentationYield.value, null);
    assert.ok(result.fermentationYield.diagnosticCodes.includes('MISSING_INPUT:substrate_consumed'));
    assert.equal(result.batchVariability.status, 'missing_inputs');
    assert.ok(result.batchVariability.diagnosticCodes.includes('COHORT_REQUIRED'));
    assert.equal(JSON.stringify(result).includes('READY_FOR_ENGINEERING_REVIEW'), false);
  }

  const cohortResult = evaluateBatchVariability({
    cohort: cohort([
      cohortRun('RUN-PILOT-001', 120, { sourceRef: 'synthetic-fixture://PF-PROT-001/MEAS-RUN-PILOT-001-enzyme_activity' }),
      cohortRun('RUN-PILOT-002', 150, { sourceRef: 'synthetic-fixture://PF-PROT-001/MEAS-RUN-PILOT-002-enzyme_activity' }),
      cohortRun('RUN-PILOT-003', 135, { sourceRef: 'synthetic-fixture://PF-PROT-001/MEAS-RUN-PILOT-003-enzyme_activity' }),
      cohortRun('CERT-FS-LOT-DEMO-002', 470, { groupingValue: 'FS-LOT-DEMO-002', sourceRef: 'synthetic-fixture://PF-PROT-001/MEAS-FS-LOT-DEMO-002-substrate_mass_fraction' })
    ])
  }, 'FS-LOT-DEMO-001');
  assert.equal(cohortResult.n, 3);
  assert.deepEqual(cohortResult.includedRunIds, ['RUN-PILOT-001', 'RUN-PILOT-002', 'RUN-PILOT-003']);
  assert.equal(cohortResult.mean.value / 1e6, 135);
  assert.equal(cohortResult.standardDeviation.value / 1e6, 15);
  assert.equal(cohortResult.coefficientOfVariationPercent.value, 11.11111111111111);
  assert.ok(cohortResult.excluded.some((item) => item.runId === 'CERT-FS-LOT-DEMO-002' && item.reason.includes('FS-LOT-DEMO-002')));
});
