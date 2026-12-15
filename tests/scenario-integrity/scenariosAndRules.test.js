'use strict';

// Scenario oracles and the remaining data rules.
// DATA-005 quantity provenance is present on every envelope.
// DATA-006 expected findings stay isolated from domain evidence.
// DATA-009 design-basis criteria carry selection metadata and no universal threshold.
// Scenarios A-D must match the evidence-completeness rules, not a calculated scale-up.

const test = require('node:test');
const assert = require('node:assert/strict');
const { CALCULATIONS, READINESS } = require('../lib/constants');
const { loadDataset, domainEntries, collectQuantities, walkObjects } = require('../lib/loadDataset');
const { evaluateScenarios, projectFinding } = require('../lib/scenarios');
const { findOracleLeaks } = require('../lib/oracleIsolation');

const BANNED_IN_DOMAIN = [
  'INSUFFICIENT_EVIDENCE',
  'CONDITIONAL',
  'READY_FOR_ENGINEERING_REVIEW',
  '"testOnly"',
  'ORACLE-'
];

test('DATA-005 every quantity envelope has provenance and an evidence record', () => {
  const dataset = loadDataset();
  for (const entry of domainEntries(dataset)) {
    for (const quantity of collectQuantities(entry.json)) {
      assert.equal(quantity.dataClass, 'synthetic_demo', entry.name);
      assert.equal(typeof quantity.sourceRef, 'string');
      assert.match(quantity.sourceRef, /^synthetic-fixture:\/\/PF-PROT-001\//);
      assert.ok(quantity.qualityStatus, entry.name);
      assert.ok(quantity.valueKind, entry.name);
      assert.equal(typeof quantity.unit, 'string');
      assert.equal(typeof quantity.basis, 'string');
    }
    walkObjects(entry.json, (obj) => {
      if (obj.entity !== 'measurement') {
        return;
      }
      assert.equal(obj.evidence.entity, 'evidence_record', obj.id);
      assert.equal(obj.evidence.dataClass, 'synthetic_demo', obj.id);
      assert.match(obj.evidence.sourceRef, /^synthetic-fixture:\/\//);
      assert.equal(obj.evidence.supportsProcessAuthority, false, obj.id);
      assert.ok(obj.evidence.statement.length >= 20, obj.id);
    });
  }
});

test('DATA-006 expected findings are test-only and are not domain evidence', () => {
  const dataset = loadDataset();
  const oracle = dataset.documents['expected-findings.json'];
  assert.equal(oracle.testOnly, true);
  assert.equal(oracle.isolatedFromDomainEvidence, true);
  assert.equal(oracle.entity, 'expected_findings_file');
  assert.deepEqual(
    oracle.findings.map((item) => item.scenarioId),
    ['A', 'B', 'C', 'D']
  );
  for (const finding of oracle.findings) {
    assert.equal(finding.testOnly, true);
    assert.equal(finding.entity, 'expected_finding');
    assert.equal(finding.authority, 'none');
    assert.equal(finding.expectedCalculationExecution, 'not_calculated');
    assert.equal(finding.supportsProcessAuthority, false);
    assert.deepEqual(
      finding.calculationIds,
      CALCULATIONS.map((item) => item.id)
    );
  }
  for (const entry of domainEntries(dataset)) {
    for (const banned of BANNED_IN_DOMAIN) {
      assert.equal(entry.text.includes(banned), false, `${entry.name} contains ${banned}`);
    }
    const leaks = findOracleLeaks(entry.json, entry.name);
    assert.deepEqual(leaks, [], `${entry.name} oracle leak: ${JSON.stringify(leaks)}`);
    walkObjects(entry.json, (obj) => {
      assert.notEqual(obj.entity, 'expected_finding', entry.name);
      assert.notEqual(obj.testOnly, true, entry.name);
    });
  }
  const planted = { id: 'VES-PLANTED', expectedReadiness: 'READY_FOR_ENGINEERING_REVIEW' };
  const plantedLeaks = findOracleLeaks(planted, 'planted');
  assert.ok(plantedLeaks.some((leak) => leak.path.endsWith('expectedReadiness')));
  const joinedRefs = domainEntries(dataset)
    .map((entry) => entry.text)
    .join('\n');
  assert.equal(joinedRefs.includes('expected-findings.json'), false);
});

test('DATA-009 criteria record source, rationale, unit, applicability, and unapproved metadata', () => {
  const { documents } = loadDataset();
  const basis = documents['design-basis.json'];
  assert.equal(basis.dimensions.length, 5);
  for (const dimension of basis.dimensions) {
    assert.equal(dimension.universalThreshold, false);
    assert.equal(dimension.dataClass, 'synthetic_demo');
  }
  assert.equal(basis.criteria.length, 11);
  for (const criterion of basis.criteria) {
    assert.equal(criterion.source, 'synthetic_demo_engineer_selection');
    assert.ok(criterion.rationale.includes('Synthetic demo selection'));
    assert.ok(criterion.rationale.includes('No numeric limit is declared.'));
    assert.equal(typeof criterion.unit, 'string');
    assert.ok(criterion.unit.length > 0);
    assert.ok(
      ['pilot_to_manufacturing', 'pilot_runs', 'feedstock_and_downstream'].includes(
        criterion.applicability
      )
    );
    assert.equal(criterion.threshold, null);
    assert.equal(criterion.universalThreshold, false);
    assert.equal(criterion.approval.state, 'synthetic_demo_not_approved');
    assert.equal(criterion.approval.approverRef, null);
    assert.equal(criterion.approval.approvedAt, null);
    assert.equal(criterion.approval.dataClass, 'synthetic_demo');
    assert.equal(criterion.validatedIndustrialBenchmark, false);
  }
  const calculations = basis.criteria.filter((item) => item.criterionKind === 'calculation');
  const watches = basis.criteria.filter((item) => item.criterionKind === 'evidence_watch');
  assert.equal(calculations.length, 9);
  assert.equal(watches.length, 2);
  assert.deepEqual(
    calculations.map((item) => item.calculationId),
    CALCULATIONS.map((item) => item.id)
  );
  for (const watch of watches) {
    assert.equal(watch.calculationId, null);
    assert.equal(watch.dimensionId, 'DIM-MATERIALS');
  }
});

test('Scenarios A-D match the isolated oracles', () => {
  const { documents } = loadDataset();
  const evaluated = evaluateScenarios(documents);
  const oracle = documents['expected-findings.json'].findings.map(projectFinding);
  assert.deepEqual(evaluated.map(projectFinding), oracle);
  assert.equal(evaluated[0].expectedReadiness, READINESS.READY_FOR_ENGINEERING_REVIEW);
  assert.equal(evaluated[1].expectedReadiness, READINESS.INSUFFICIENT_EVIDENCE);
  assert.equal(evaluated[2].expectedReadiness, READINESS.INSUFFICIENT_EVIDENCE);
  assert.equal(evaluated[3].expectedReadiness, READINESS.CONDITIONAL);
  assert.deepEqual(evaluated[1].expectedEvidenceGaps, [
    'volumetric_mass_transfer_coefficient',
    'oxygen_transfer_rate'
  ]);
  assert.deepEqual(evaluated[2].expectedEvidenceGaps, ['cooling_duty']);
  assert.deepEqual(evaluated[3].expectedEvidenceGaps, ['downstream_processing_capacity']);
});

test('performance results stay not_calculated in every scenario', () => {
  const { documents } = loadDataset();
  const runs = [
    ...documents['laboratory-runs.json'].runs,
    ...documents['pilot-runs.json'].runs
  ];
  for (const run of runs) {
    assert.deepEqual(
      run.performanceResults.map((item) => item.calculationId),
      CALCULATIONS.map((item) => item.id)
    );
    for (const result of run.performanceResults) {
      assert.equal(result.status, 'not_calculated');
      assert.equal(result.reasonCode, 'engine_out_of_scope');
      assert.equal(result.formulaVersion, 's2-not-executed');
      assert.deepEqual(result.inputMeasurementIds, []);
      assert.equal(result.resultValue, null);
    }
  }
});
