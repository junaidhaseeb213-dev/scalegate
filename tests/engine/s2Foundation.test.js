'use strict';

// S2.0 foundation checks.
// The packet validator and the formula registry are exercised here.
// No formula is allowed to return a calculated number in this stage.

const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { CALCULATIONS } = require('../lib/constants');
const { loadDataset, domainEntries, SCHEMA_DIR } = require('../lib/loadDataset');
const { findOracleLeaks } = require('../lib/oracleIsolation');
const { validateAgainstFile } = require('../lib/schemaValidator');

function packetFrom(documents) {
  return {
    campaign: documents['campaign.json'],
    hostProduct: documents['host-product.json'],
    vessels: documents['vessel-profiles.json'].vessels,
    runs: [
      ...documents['laboratory-runs.json'].runs,
      ...documents['pilot-runs.json'].runs
    ],
    lots: documents['feedstock-lots.json'].lots,
    downstream: documents['downstream-profile.json'],
    designBasis: documents['design-basis.json'],
    manufacturingTarget: documents['manufacturing-target.json']
  };
}

function codes(report) {
  return report.diagnostics.map((item) => item.code);
}

test('S2.0 validator accepts the synthetic packet and preserves it', async () => {
  const { validatePacket } = await import('../../src/domain/validatePacket.js');
  const packet = packetFrom(loadDataset().documents);
  const before = JSON.stringify(packet);
  const report = validatePacket(packet);
  assert.equal(JSON.stringify(packet), before);
  assert.equal(report.ok, true, JSON.stringify(report.diagnostics, null, 2));
  assert.equal(report.schemaVersion, '2.0.0');
  assert.equal(report.dataClass, 'synthetic_demo');
  assert.deepEqual(report.diagnostics, []);
  for (const item of report.diagnostics) {
    assert.equal(typeof item.path, 'string');
    assert.equal(typeof item.code, 'string');
    assert.equal(typeof item.message, 'string');
    assert.ok(['error', 'warning', 'info'].includes(item.severity));
  }
});

test('S2.0 distinguishes measured zero, absence, non-finite values, and bad references', async () => {
  const { validatePacket } = await import('../../src/domain/validatePacket.js');
  const base = packetFrom(loadDataset().documents);

  const measuredZero = structuredClone(base);
  const power = measuredZero.vessels[0].measurements.find((item) => item.quantityKind === 'impeller_power');
  power.quantity.value = 0;
  power.quantity.valueKind = 'measured_zero';
  power.quantity.qualityStatus = 'measured_zero';
  assert.equal(validatePacket(measuredZero).ok, true);

  const declaredZero = structuredClone(base);
  const declared = declaredZero.vessels[0].measurements.find((item) => item.quantityKind === 'impeller_power');
  declared.quantity.value = 0;
  declared.quantity.valueKind = 'declared_fixture';
  declared.quantity.qualityStatus = 'synthetic_unvalidated';
  const declaredReport = validatePacket(declaredZero);
  assert.equal(declaredReport.ok, false);
  assert.ok(codes(declaredReport).includes('ZERO_WITHOUT_MEASURED_ZERO'));

  const absent = structuredClone(base);
  const absentPower = absent.vessels[0].measurements.find((item) => item.quantityKind === 'impeller_power');
  absentPower.quantity.value = null;
  absentPower.quantity.valueKind = 'absent';
  absentPower.quantity.qualityStatus = 'absent_not_zero';
  assert.equal(validatePacket(absent).ok, true);

  const nanPacket = structuredClone(base);
  nanPacket.vessels[0].measurements.find((item) => item.quantityKind === 'impeller_power').quantity.value = NaN;
  assert.ok(codes(validatePacket(nanPacket)).includes('NON_FINITE'));

  const infinitePacket = structuredClone(base);
  infinitePacket.vessels[0].measurements.find((item) => item.quantityKind === 'impeller_power').quantity.value = Infinity;
  assert.ok(codes(validatePacket(infinitePacket)).includes('NON_FINITE'));

  const negativePacket = structuredClone(base);
  const negative = negativePacket.vessels[0].measurements.find((item) => item.quantityKind === 'impeller_power');
  negative.quantity.value = -1;
  negative.quantity.valueKind = 'declared_fixture';
  assert.ok(codes(validatePacket(negativePacket)).includes('NEGATIVE_MAGNITUDE'));

  const broken = structuredClone(base);
  broken.runs[0].vesselId = 'VES-DOES-NOT-EXIST';
  assert.ok(codes(validatePacket(broken)).includes('BROKEN_REF'));

  const cross = structuredClone(base);
  cross.runs[0].campaignId = 'PF-OTHER';
  assert.ok(codes(validatePacket(cross)).includes('CROSS_CAMPAIGN_REF'));

  const duplicate = structuredClone(base);
  duplicate.runs[0].id = duplicate.vessels[0].id;
  assert.ok(codes(validatePacket(duplicate)).includes('DUPLICATE_ID'));

  const overflow = structuredClone(base);
  const working = overflow.vessels[0].measurements.find((item) => item.quantityKind === 'working_volume');
  const total = overflow.vessels[0].measurements.find((item) => item.quantityKind === 'total_volume');
  working.quantity.value = total.quantity.value + 1;
  assert.ok(codes(validatePacket(overflow)).includes('WORKING_VOLUME_EXCEEDS_TOTAL'));
});

test('a domain object with expectedReadiness fails oracle isolation', () => {
  const dataset = loadDataset();
  for (const entry of domainEntries(dataset)) {
    assert.deepEqual(findOracleLeaks(entry.json, entry.name), []);
  }
  const planted = { id: 'VES-PLANTED', expectedReadiness: 'READY_FOR_ENGINEERING_REVIEW' };
  const leaks = findOracleLeaks(planted, 'planted');
  assert.ok(leaks.some((leak) => leak.path.endsWith('expectedReadiness')));
  assert.ok(findOracleLeaks({ id: 'ORACLE-PLANTED' }, 'planted').length > 0);
});

test('S2.0 registry lists nine formulas and leaves non-mechanical formulas deferred', async () => {
  const { listFormulas, inspectFormula } = await import('../../src/engine/registry.js');
  const formulas = listFormulas();
  assert.deepEqual(formulas.map((item) => item.formulaId), CALCULATIONS.map((item) => item.id));
  for (const formula of formulas) {
    assert.equal(formula.formulaVersion, '2.0.0');
    assert.equal(formula.canonicalUnit, CALCULATIONS.find((item) => item.id === formula.formulaId).unit);
    assert.deepEqual(formula.dependsOnFormulaIds, []);
    const implemented = new Set([
      'specific_power_input',
      'impeller_tip_speed',
      'oxygen_transfer_rate',
      'oxygen_uptake_rate',
      'volumetric_productivity',
      'fermentation_yield',
      'batch_variability',
      'heat_removal_comparison'
    ]);
    assert.equal(formula.evaluation, implemented.has(formula.formulaId) ? 'implemented' : 'deferred');
  }
  assert.equal(formulas.find((item) => item.formulaId === 'volumetric_mass_transfer_coefficient').adoption, 'not_adopted');

  const inputs = {
    rotational_speed: { value: 3, unit: '1/s', sourceRef: 'synthetic-fixture://test/n', basis: 'rotational_speed' },
    impeller_diameter: { value: 0.18, unit: 'm', sourceRef: 'synthetic-fixture://test/d', basis: 'primary_impeller' }
  };
  const before = JSON.stringify(inputs);
  const tip = inspectFormula('impeller_tip_speed', inputs, 'PF-PROT-001');
  assert.equal(JSON.stringify(inputs), before);
  assert.equal(tip.status, 'calculated');
  assert.equal(tip.value, Math.PI * 0.18 * 3);
  assert.equal(tip.inputs.normalized.length, 2);
  assert.equal(tip.diagnosticCodes.includes('FORMULA_EVALUATION_DEFERRED'), false);
  assert.equal(tip.dataClass, 'synthetic_demo');
  assert.equal(tip.canonicalUnit, 'm/s');

  const missingTip = inspectFormula('impeller_tip_speed', { rotational_speed: { value: 3, unit: '1/s' } }, 'PF-PROT-001');
  assert.equal(missingTip.status, 'missing_inputs');
  assert.equal(missingTip.value, null);
  assert.ok(missingTip.diagnosticCodes.includes('MISSING_INPUT:impeller_diameter'));

  const kla = inspectFormula('volumetric_mass_transfer_coefficient', {
    volumetric_mass_transfer_coefficient: { value: 0.05, unit: '1/s' }
  }, 'PF-PROT-001');
  assert.equal(kla.status, 'not_applicable');
  assert.equal(kla.value, null);
  assert.ok(kla.diagnosticCodes.includes('FORMULA_NOT_ADOPTED'));

  const unknown = inspectFormula('not_a_formula', {}, 'PF-PROT-001');
  assert.equal(unknown.status, 'not_applicable');
  assert.equal(unknown.value, null);
  assert.ok(unknown.diagnosticCodes.includes('UNKNOWN_FORMULA'));

  const power = inspectFormula('specific_power_input', {}, 'PF-PROT-001');
  assert.equal(power.status, 'missing_inputs');
  assert.ok(power.diagnosticCodes.includes('MISSING_INPUT:impeller_power'));
  assert.ok(power.diagnosticCodes.includes('MISSING_INPUT:working_volume'));

  const heat = inspectFormula('heat_removal_comparison', {
    generation_power: { value: NaN, unit: 'W' },
    removal_power: { value: 1, unit: 'W' }
  }, 'PF-PROT-001');
  assert.equal(heat.status, 'invalid_inputs');
  assert.equal(heat.value, null);

  const errors = validateAgainstFile(path.join(SCHEMA_DIR, 'engine-result.schema.json'), tip);
  assert.deepEqual(errors, [], errors.join('\n'));
  const absentComparison = {
    status: 'missing_inputs',
    delta: null,
    ratio: null,
    relativeChangePct: null,
    ratioStatus: 'not_applicable',
    ratioReason: null,
    canonicalUnit: null,
    dimension: null,
    diagnosticCodes: [],
    source: null,
    target: null,
    assumptions: []
  };
  const report = {
    schemaVersion: '2.0.0',
    dataClass: 'synthetic_demo',
    contextId: 'PF-PROT-001',
    engineVersion: '2.0.0',
    inputFingerprint: 'a'.repeat(64),
    nonAuthorityStatement: 'synthetic_demo records have no process authority.',
    humanReviewDisposition: 'pending_human_review',
    results: [tip, power],
    comparisons: {
      nameplateQuotient: {
        value: null,
        unit: null,
        basis: null,
        role: 'label_ratio',
        isWorkingVolumeComparison: false,
        isCriterion: false
      },
      workingVolume: absentComparison,
      nominalVolume: absentComparison,
      impellerPower: absentComparison,
      specificPower: absentComparison,
      tipSpeed: absentComparison
    },
    evidenceCoverage: [],
    diagnostics: []
  };
  const reportErrors = validateAgainstFile(path.join(SCHEMA_DIR, 'evaluation-report.schema.json'), report);
  assert.deepEqual(reportErrors, [], reportErrors.join('\n'));
});
