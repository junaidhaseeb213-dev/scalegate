'use strict';

// OXY-01, OXY-02, and OXY-03.
// Reported fixture OTR and OUR slots stay evidence. They are not calculated results.

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadDataset, SCHEMA_DIR } = require('../lib/loadDataset');
const { validateAgainstFile } = require('../lib/schemaValidator');

const MASS_RATE_FACTOR = 1e-3 / 3600;

function closeToLiteral(actual, literal) {
  assert.ok(Math.abs(actual - literal) < 1e-21, `${actual} vs ${literal}`);
}

function rateResult(formulaId, mgPerLitreHour, contextId) {
  return {
    schemaVersion: '2.0.0',
    resultId: `s2-0-${formulaId}-${contextId}`,
    formulaId,
    formulaVersion: '2.0.0',
    contextId,
    status: 'calculated',
    value: mgPerLitreHour * MASS_RATE_FACTOR,
    canonicalUnit: 'kg/(m3*s)',
    inputs: { original: [], normalized: [] },
    sourceRefs: ['synthetic-fixture://PF-PROT-001/oxygen/rate'],
    assumptions: [],
    limitations: ['Supplied rate result for the balance.'],
    uncertainty: null,
    diagnosticCodes: [],
    dataClass: 'synthetic_demo',
    timeWindow: 'average'
  };
}

test('OXY-T1 through OXY-T8 calculate or block oxygen evidence', async () => {
  const {
    evaluateDissolvedOxygenBalance,
    evaluateOxygenTransferRate,
    evaluateOxygenUptakeRate
  } = await import('../../src/engine/oxygen.js');
  const { inspectFormula } = await import('../../src/engine/registry.js');

  const otrInputs = {
    volumetric_mass_transfer_coefficient: {
      value: 2,
      unit: 'h-1',
      sourceRef: 'synthetic-fixture://PF-PROT-001/oxygen/kla'
    },
    oxygen_saturation_concentration: {
      value: 5,
      unit: 'mg/L',
      basis: 'oxygen_mass',
      sourceRef: 'synthetic-fixture://PF-PROT-001/oxygen/saturation'
    },
    dissolved_oxygen_concentration: {
      value: 3,
      unit: 'mg/L',
      basis: 'oxygen_mass',
      sourceRef: 'synthetic-fixture://PF-PROT-001/oxygen/bulk'
    }
  };
  const before = JSON.stringify(otrInputs);
  const t1 = evaluateOxygenTransferRate(otrInputs, 'OXY-T1');
  assert.equal(JSON.stringify(otrInputs), before);
  assert.equal(t1.status, 'calculated');
  assert.equal(t1.value, 4 * MASS_RATE_FACTOR);
  closeToLiteral(t1.value, 1.1111111111111112e-6);
  assert.equal(t1.value / MASS_RATE_FACTOR, 4);
  assert.equal(t1.canonicalUnit, 'kg/(m3*s)');
  assert.equal(inspectFormula('oxygen_transfer_rate', otrInputs, 'OXY-T1').value, t1.value);

  const reversed = evaluateOxygenTransferRate({
    ...otrInputs,
    dissolved_oxygen_concentration: { ...otrInputs.dissolved_oxygen_concentration, value: 8 }
  }, 'OXY-reverse');
  assert.equal(reversed.status, 'calculated');
  assert.equal(reversed.value, -6 * MASS_RATE_FACTOR);
  assert.ok(reversed.value < 0);

  const ourInputs = {
    specific_oxygen_uptake_rate: {
      value: 2,
      unit: 'mg O2/(g_dry*h)',
      basis: 'biomass_dry_mass',
      sourceRef: 'synthetic-fixture://PF-PROT-001/oxygen/specific-uptake'
    },
    biomass_concentration: {
      value: 3,
      unit: 'g_dry/L',
      basis: 'biomass_dry_mass',
      sourceRef: 'synthetic-fixture://PF-PROT-001/oxygen/biomass'
    }
  };
  const t2 = evaluateOxygenUptakeRate(ourInputs, 'OXY-T2');
  assert.equal(t2.status, 'calculated');
  assert.equal(t2.value, 6 * MASS_RATE_FACTOR);
  closeToLiteral(t2.value, 1.6666666666666667e-6);
  assert.equal(t2.value / MASS_RATE_FACTOR, 6);
  assert.equal(t2.canonicalUnit, 'kg/(m3*s)');

  const balanceInputs = {
    oxygen_transfer_rate: rateResult('oxygen_transfer_rate', 4, 'OXY-T3'),
    oxygen_uptake_rate: rateResult('oxygen_uptake_rate', 6, 'OXY-T3'),
    wellMixed: true,
    constantVolume: true,
    negligibleNetLiquidExchange: true,
    otrWindow: 'average',
    ourWindow: 'average'
  };
  const t3 = evaluateDissolvedOxygenBalance(balanceInputs, 'OXY-T3');
  const signedDifference = (4 * MASS_RATE_FACTOR) - (6 * MASS_RATE_FACTOR);
  assert.equal(t3.derivative.status, 'calculated_with_assumptions');
  assert.equal(t3.derivative.value, signedDifference);
  assert.equal(t3.derivative.value, -5.555555555555556e-7);
  assert.ok(Math.abs((t3.derivative.value / MASS_RATE_FACTOR) - (-2)) < 1e-12);
  assert.equal(t3.derivative.canonicalUnit, 'kg/(m3*s)');
  assert.ok(t3.derivative.diagnosticCodes.some((code) => code.startsWith('UPSTREAM:s2-0-oxygen_transfer_rate-')));
  assert.equal(inspectFormula('dissolved_oxygen_balance', balanceInputs, 'OXY-T3').value, t3.derivative.value);

  const percent = evaluateOxygenTransferRate({
    volumetric_mass_transfer_coefficient: { value: 0.05, unit: '1/s' },
    oxygen_saturation_concentration: { value: null, unit: 'mg/L', valueKind: 'absent' },
    dissolved_oxygen_concentration: {
      value: 30,
      unit: '%_air_saturation',
      sourceRef: 'synthetic-fixture://PF-PROT-001/oxygen/percent-do'
    }
  }, 'OXY-T4');
  assert.ok(percent.status === 'missing_inputs' || percent.status === 'incompatible_basis');
  assert.equal(percent.value, null);
  assert.equal(JSON.stringify(percent).includes('0.3'), false);

  const reported = {
    value: 0.02,
    unit: 'mol/m3/s',
    basis: 'synthetic_evidence_slot',
    sourceRef: 'synthetic-fixture://PF-PROT-001/oxygen/reported-otr'
  };
  const t5 = evaluateOxygenTransferRate({
    volumetric_mass_transfer_coefficient: { value: null, unit: '1/s', valueKind: 'absent', sourceRef: 'synthetic-fixture://PF-PROT-001/oxygen/kla-absent' },
    oxygen_saturation_concentration: otrInputs.oxygen_saturation_concentration,
    dissolved_oxygen_concentration: otrInputs.dissolved_oxygen_concentration,
    reported_oxygen_transfer_rate: reported
  }, 'OXY-T5');
  assert.equal(t5.status, 'missing_inputs');
  assert.equal(t5.value, null);
  assert.notEqual(t5.value, reported.value);
  assert.equal(t5.inputs.original.find((item) => item.key === 'reported_oxygen_transfer_rate').value, 0.02);

  const wet = evaluateOxygenUptakeRate({
    specific_oxygen_uptake_rate: ourInputs.specific_oxygen_uptake_rate,
    biomass_concentration: {
      value: 3,
      unit: 'g_wet/L',
      basis: 'biomass_wet_mass',
      sourceRef: 'synthetic-fixture://PF-PROT-001/oxygen/wet-biomass'
    }
  }, 'OXY-T6');
  assert.equal(wet.status, 'incompatible_basis');
  assert.equal(wet.value, null);
  assert.ok(wet.diagnosticCodes.includes('BASIS_MISMATCH'));

  const peak = evaluateDissolvedOxygenBalance({
    oxygen_transfer_rate: rateResult('oxygen_transfer_rate', 4, 'OXY-T7'),
    oxygen_uptake_rate: rateResult('oxygen_uptake_rate', 6, 'OXY-T7'),
    otrWindow: 'average',
    ourWindow: 'peak',
    wellMixed: true,
    constantVolume: true,
    negligibleNetLiquidExchange: true
  }, 'OXY-T7');
  assert.equal(peak.derivative.status, 'incompatible_basis');
  assert.equal(peak.derivative.value, null);
  assert.equal(peak.arithmeticComparison, null);
  assert.equal(JSON.stringify(peak).includes(String((4 * MASS_RATE_FACTOR) - (6 * MASS_RATE_FACTOR))), false);

  const fedBatch = evaluateDissolvedOxygenBalance({
    oxygen_transfer_rate: rateResult('oxygen_transfer_rate', 4, 'OXY-T8'),
    oxygen_uptake_rate: rateResult('oxygen_uptake_rate', 6, 'OXY-T8'),
    otrWindow: 'average',
    ourWindow: 'average',
    volumeRegime: 'fed_batch',
    wellMixed: true,
    constantVolume: false,
    negligibleNetLiquidExchange: false
  }, 'OXY-T8');
  assert.ok(fedBatch.derivative.status === 'incompatible_basis' || fedBatch.derivative.status === 'missing_inputs');
  assert.equal(fedBatch.derivative.value, null);
  assert.equal(fedBatch.arithmeticComparison.label, 'OTR - OUR');
  assert.equal(fedBatch.arithmeticComparison.value, (4 * MASS_RATE_FACTOR) - (6 * MASS_RATE_FACTOR));
  assert.equal(fedBatch.arithmeticComparison.role, 'signed_arithmetic_difference');

  for (const item of [t1, t2, t3.derivative]) {
    const errors = validateAgainstFile(path.join(SCHEMA_DIR, 'engine-result.schema.json'), item);
    assert.deepEqual(errors, [], errors.join('\n'));
  }
});

test('S1 oxygen fixtures stay missing_inputs and keep reported rates separate', async () => {
  const { evaluateOxygenEvidence } = await import('../../src/engine/oxygen.js');
  const source = fs.readFileSync(path.join('src', 'engine', 'oxygen.js'), 'utf8');
  assert.equal(source.includes('expected-findings'), false);
  const documents = loadDataset().documents;
  const groups = [];
  for (const vessel of documents['vessel-profiles.json'].vessels) {
    groups.push([vessel.id, vessel.measurements]);
  }
  for (const run of documents['laboratory-runs.json'].runs) {
    groups.push([run.id, run.measurements]);
  }
  for (const run of documents['pilot-runs.json'].runs) {
    groups.push([run.id, run.measurements]);
  }
  for (const slice of documents['manufacturing-target.json'].scenarios) {
    groups.push([slice.id, slice.measurements]);
  }

  assert.ok(groups.length >= 3);
  for (const [contextId, measurements] of groups) {
    const evidence = evaluateOxygenEvidence(measurements, contextId);
    for (const result of [evidence.oxygenTransferRate, evidence.oxygenUptakeRate, evidence.dissolvedOxygenBalance]) {
      assert.equal(result.status, 'missing_inputs', contextId);
      assert.equal(result.value, null, contextId);
      assert.notEqual(result.status, 'calculated', contextId);
    }
    if (evidence.reportedOxygenTransferRate && typeof evidence.reportedOxygenTransferRate.value === 'number') {
      assert.notEqual(evidence.oxygenTransferRate.value, evidence.reportedOxygenTransferRate.value, contextId);
      assert.equal(
        evidence.oxygenTransferRate.inputs.original.find((item) => item.key === 'reported_oxygen_transfer_rate').value,
        evidence.reportedOxygenTransferRate.value
      );
    }
    if (evidence.reportedOxygenUptakeRate && typeof evidence.reportedOxygenUptakeRate.value === 'number') {
      assert.notEqual(evidence.oxygenUptakeRate.value, evidence.reportedOxygenUptakeRate.value, contextId);
      assert.equal(evidence.reportedOxygenUptakeRate.basis, 'offgas_standin');
    }
    assert.equal(evidence.arithmeticComparison, null, contextId);
    assert.ok(evidence.dissolvedOxygenBalance.diagnosticCodes.some((code) => code.startsWith('UPSTREAM:')));
    assert.equal(JSON.stringify(evidence).includes('READY_FOR_ENGINEERING_REVIEW'), false);
  }
});
