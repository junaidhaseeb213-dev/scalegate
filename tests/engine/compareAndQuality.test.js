'use strict';

// Cross-scale comparison and evidence quality.
// Unapproved criteria stay undetermined. Null evidence is not zero.

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadDataset } = require('../lib/loadDataset');

function quantity(value, unit, basis, quantityKind) {
  return {
    value,
    unit,
    basis,
    quantityKind,
    parameterId: 'demo-parameter',
    sourceRef: 'synthetic-fixture://PF-PROT-001/compare/unit'
  };
}

function dimensionNamed(report, dimension) {
  return report.evidenceCoverage.find((entry) => entry.dimension === dimension);
}

function fields(report, dimension, field) {
  return dimensionNamed(report, dimension).items.filter((entry) => entry.field === field);
}

test('comparisons keep delta, ratio, and incompatible bases apart', async () => {
  const { compareQuantities, comparePilotToManufacturing } = await import('../../src/engine/compare.js');
  const { evaluateVesselMechanics } = await import('../../src/engine/mechanical.js');

  const same = compareQuantities(
    quantity(10, 'm', 'primary_impeller', 'impeller_diameter'),
    quantity(12, 'm', 'primary_impeller', 'impeller_diameter')
  );
  assert.equal(same.status, 'calculated');
  assert.equal(same.delta, 2);
  assert.equal(same.ratio, 1.2);
  assert.equal(same.relativeChangePct, 20);
  assert.equal(same.ratioStatus, 'calculated');

  const zero = compareQuantities(
    quantity(0, 'm', 'primary_impeller', 'impeller_diameter'),
    quantity(12, 'm', 'primary_impeller', 'impeller_diameter')
  );
  assert.equal(zero.delta, 12);
  assert.equal(zero.ratio, null);
  assert.equal(zero.relativeChangePct, null);
  assert.equal(zero.ratioStatus, 'not_applicable');
  assert.equal(zero.ratioReason, 'undefined_zero_reference');
  assert.equal(JSON.stringify(zero).includes('Infinity'), false);

  const assay = compareQuantities(
    quantity(10, 'U/mL', 'enzyme_activity', 'enzyme_activity'),
    quantity(12, 'g/L', 'protein_mass_concentration', 'protein_mass_concentration')
  );
  assert.equal(assay.status, 'incompatible_basis');
  assert.equal(assay.delta, null);
  assert.equal(assay.ratio, null);
  assert.ok(assay.diagnosticCodes.includes('ASSAY_CONVERSION_BLOCKED'));

  const volumeBasis = compareQuantities(
    quantity(0.35, 'm3', 'working_volume', 'volume'),
    quantity(7, 'm3', 'nominal_volume', 'volume')
  );
  assert.equal(volumeBasis.status, 'incompatible_basis');
  assert.equal(volumeBasis.delta, null);
  assert.ok(volumeBasis.diagnosticCodes.includes('BASIS_MISMATCH'));

  const powerBasis = compareQuantities(
    quantity(400, 'W', 'shaft_power', 'impeller_power'),
    quantity(15000, 'W', 'nameplate_power', 'impeller_power')
  );
  assert.equal(powerBasis.status, 'incompatible_basis');
  assert.equal(powerBasis.delta, null);

  const dutyBasis = compareQuantities(
    quantity(1000, 'W', 'rated_duty', 'cooling_duty'),
    quantity(1200, 'W', 'process_demand', 'cooling_duty')
  );
  assert.equal(dutyBasis.status, 'incompatible_basis');
  assert.equal(dutyBasis.delta, null);
  assert.equal(dutyBasis.ratio, null);

  const absolute = compareQuantities(
    { value: 25, unit: '°C', basis: 'temperature_absolute', quantityKind: 'temperature_absolute', parameterId: 'broth_temperature' },
    { value: 30, unit: '°C', basis: 'temperature_absolute', quantityKind: 'temperature_absolute', parameterId: 'broth_temperature' }
  );
  assert.equal(absolute.delta, 5);
  assert.equal(absolute.ratio, null);
  assert.equal(absolute.ratioReason, 'affine_or_signed_scale');

  const documents = loadDataset().documents;
  const before = JSON.stringify(documents['vessel-profiles.json']);
  const scale = comparePilotToManufacturing(documents);
  assert.equal(JSON.stringify(documents['vessel-profiles.json']), before);
  assert.equal(scale.workingVolume.source.value, 0.35);
  assert.equal(scale.workingVolume.target.value, 7);
  assert.equal(scale.workingVolume.ratio, 7 / 0.35);
  assert.equal(scale.nominalVolume.source.value, 0.5);
  assert.equal(scale.nominalVolume.target.value, 10);
  assert.equal(scale.nominalVolume.ratio, 10 / 0.5);
  assert.notEqual(scale.workingVolume.delta, scale.nominalVolume.delta);
  assert.equal(scale.nameplateQuotient.value, 20);
  assert.equal(scale.nameplateQuotient.basis, 'nominal_nameplate');
  assert.equal(scale.nameplateQuotient.isWorkingVolumeComparison, false);
  assert.equal(scale.nameplateQuotient.isCriterion, false);
  assert.equal(scale.workingVolume.source.value === 0.5, false);

  const pilot = documents['vessel-profiles.json'].vessels.find((entry) => entry.id === 'VES-PILOT-500L');
  const manufacturing = documents['vessel-profiles.json'].vessels.find((entry) => entry.id === 'VES-MFG-10000L');
  const pilotMechanics = evaluateVesselMechanics(pilot);
  const manufacturingMechanics = evaluateVesselMechanics(manufacturing);
  assert.equal(scale.specificPower.status, 'calculated');
  assert.equal(scale.specificPower.source.value, pilotMechanics.specificPower.value);
  assert.equal(scale.specificPower.target.value, manufacturingMechanics.specificPower.value);
  assert.equal(scale.specificPower.ratio, manufacturingMechanics.specificPower.value / pilotMechanics.specificPower.value);
  assert.equal(scale.tipSpeed.status, 'calculated');
  assert.equal(scale.tipSpeed.source.value, pilotMechanics.tipSpeed.value);
  assert.equal(scale.tipSpeed.target.value, manufacturingMechanics.tipSpeed.value);
  assert.equal(scale.impellerPower.source.basis, 'ungassed_power');
  assert.equal(scale.impellerPower.delta, 15000 - 400);
});

test('quality keeps coverage, compatibility, and review independent across scenarios A-D', async () => {
  const { assessEngineeringCompatibility, evaluateScenarioQuality, governUncertainty } = await import('../../src/engine/quality.js');
  const compareSource = fs.readFileSync(path.join('src', 'engine', 'compare.js'), 'utf8');
  const qualitySource = fs.readFileSync(path.join('src', 'engine', 'quality.js'), 'utf8');
  assert.equal(compareSource.includes('expected-findings'), false);
  assert.equal(qualitySource.includes('expected-findings'), false);

  const preserved = governUncertainty({ uncertainty: { note: 'source interval' } });
  assert.deepEqual(preserved.uncertainty, { note: 'source interval' });
  assert.equal(preserved.status, 'preserved');
  assert.equal(governUncertainty({}).uncertainty, null);
  assert.equal(governUncertainty({}).status, 'uncertainty_not_assessed');
  assert.equal(JSON.stringify(governUncertainty({})).includes('%'), false);

  const approved = {
    version: '1.0.0',
    threshold: 10,
    comparator: '<=',
    direction: 'upper_bound',
    rationale: 'Unit test reference only.',
    source: 'unit-test',
    applicability: 'pilot_to_manufacturing',
    approval: { state: 'approved' }
  };
  assert.equal(assessEngineeringCompatibility(approved, 10).status, 'within_reference');
  assert.equal(assessEngineeringCompatibility(approved, 11).status, 'outside_reference');
  assert.equal(assessEngineeringCompatibility(approved, null).status, 'indeterminate');

  const documents = loadDataset().documents;
  const unapproved = assessEngineeringCompatibility(documents['design-basis.json'].criteria[0], 1);
  assert.equal(unapproved.status, 'undetermined');
  assert.equal(unapproved.approvalState, 'synthetic_demo_not_approved');

  const reports = ['A', 'B', 'C', 'D'].map((scenarioId) => evaluateScenarioQuality(documents, scenarioId));
  for (const report of reports) {
    assert.equal(report.humanReviewDisposition, 'pending_human_review');
    assert.equal(report.engineeringCompatibility.status, 'undetermined');
    assert.equal(report.uncertainty.uncertainty, null);
    assert.equal(report.uncertainty.status, 'uncertainty_not_assessed');
    assert.equal(report.evidenceCoverage.length, 5);
    assert.equal(JSON.stringify(report).includes('READY_FOR_ENGINEERING_REVIEW'), false);
    for (const dimension of report.evidenceCoverage) {
      const counts = dimension.counts;
      assert.equal(
        dimension.applicableDenominator,
        counts.present_usable + counts.missing + counts.invalid + counts.incompatible
      );
      assert.equal(dimension.gaps.length, counts.missing + counts.invalid + counts.incompatible);
      assert.equal(Object.hasOwn(dimension, 'score'), false);
      for (const gap of dimension.gaps) {
        assert.equal(typeof gap.dimension, 'string');
        assert.equal(typeof gap.field, 'string');
        assert.equal(typeof gap.reason, 'string');
        assert.ok('formulaId' in gap);
        assert.ok('evidenceId' in gap);
      }
    }
  }

  const scenarioA = reports[0];
  assert.equal(fields(scenarioA, 'biological_and_process_robustness', 'enzyme_activity').every((entry) => entry.coverage === 'present_usable'), true);
  assert.ok(fields(scenarioA, 'biological_and_process_robustness', 'delta_t').every((entry) => entry.coverage === 'missing'));
  assert.ok(fields(scenarioA, 'biological_and_process_robustness', 'substrate_consumed').every((entry) => entry.coverage === 'missing'));
  assert.equal(fields(scenarioA, 'biological_and_process_robustness', 'cohort')[0].coverage, 'missing');
  assert.equal(fields(scenarioA, 'bioreactor_engineering_compatibility', 'volumetric_mass_transfer_coefficient')[0].coverage, 'present_usable');
  assert.equal(fields(scenarioA, 'bioreactor_engineering_compatibility', 'declared_oxygen_transfer_rate')[0].coverage, 'present_usable');
  assert.equal(fields(scenarioA, 'bioreactor_engineering_compatibility', 'oxygen_transfer_rate')[0].coverage, 'missing');
  assert.equal(fields(scenarioA, 'bioreactor_engineering_compatibility', 'cooling_duty')[0].coverage, 'present_usable');
  assert.equal(fields(scenarioA, 'bioreactor_engineering_compatibility', 'overall_heat_transfer_coefficient')[0].coverage, 'missing');
  assert.ok(dimensionNamed(scenarioA, 'industrial_and_economic_feasibility').gaps.some((gap) => gap.field === 'cost_or_tea'));

  const scenarioB = reports[1];
  const klaGap = fields(scenarioB, 'bioreactor_engineering_compatibility', 'volumetric_mass_transfer_coefficient')[0];
  const otrGap = fields(scenarioB, 'bioreactor_engineering_compatibility', 'declared_oxygen_transfer_rate')[0];
  assert.equal(klaGap.coverage, 'missing');
  assert.match(klaGap.reason, /not zero/i);
  assert.equal(otrGap.coverage, 'missing');
  assert.match(otrGap.reason, /not zero/i);
  assert.ok(fields(scenarioB, 'bioreactor_engineering_compatibility', 'specific_power_input').every((entry) => entry.coverage === 'present_usable'));
  assert.equal(fields(scenarioB, 'bioreactor_engineering_compatibility', 'cooling_duty')[0].coverage, 'present_usable');

  const scenarioC = reports[2];
  const coolingGap = fields(scenarioC, 'bioreactor_engineering_compatibility', 'cooling_duty')[0];
  assert.equal(coolingGap.coverage, 'missing');
  assert.match(coolingGap.reason, /not inferred from vessel volume/i);
  assert.equal(fields(scenarioC, 'bioreactor_engineering_compatibility', 'volumetric_mass_transfer_coefficient')[0].coverage, 'present_usable');

  const scenarioD = reports[3];
  assert.deepEqual(
    scenarioD.feedstockSpread.observations.map((entry) => entry.value),
    [510, 470, 540]
  );
  assert.equal(scenarioD.feedstockSpread.causalLinkToPilotOutcomes, null);
  assert.equal(scenarioD.feedstockSpread.processFailure, null);
  assert.equal(fields(scenarioD, 'downstream_compatibility', 'downstream_processing_capacity')[0].coverage, 'missing');
  assert.match(fields(scenarioD, 'downstream_compatibility', 'downstream_stage')[0].reason, /does not size equipment/);
});
