'use strict';

// Packet orchestration against the synthetic scenarios.
// The oracle file is read here only. The engine does not import it.

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadDataset, SCHEMA_DIR } = require('../lib/loadDataset');
const { validateAgainstFile } = require('../lib/schemaValidator');

function gapFields(report) {
  return report.evidenceCoverage.flatMap((dimension) => dimension.gaps.map((gap) => gap.field));
}

function resultFor(report, formulaId, contextId) {
  return report.results.find((item) => item.formulaId === formulaId && item.contextId === contextId);
}

test('scenarios A-D stay deterministic, explicit, and unapproved', async () => {
  const { evaluatePacket } = await import('../../src/engine/evaluatePacket.js');
  const { packetFromDocuments, selectionForScenario } = await import('../../src/engine/scenarioPacket.js');
  const source = fs.readFileSync(path.join('src', 'engine', 'evaluatePacket.js'), 'utf8');
  const resolver = fs.readFileSync(path.join('src', 'resolvers', 'index.js'), 'utf8');
  assert.equal(source.includes('expected-findings'), false);
  assert.equal(resolver.includes('expected-findings'), false);
  assert.equal(source.includes('Date.now'), false);

  const documents = loadDataset().documents;
  const findings = JSON.parse(fs.readFileSync(path.join('sample-data', 'expected-findings.json'), 'utf8')).findings;
  const packet = packetFromDocuments(documents);
  const reports = {};
  for (const finding of findings) {
    const first = evaluatePacket({
      packet,
      selection: selectionForScenario(finding.scenarioId),
      asOf: null
    });
    const second = evaluatePacket({
      packet,
      selection: selectionForScenario(finding.scenarioId),
      asOf: null
    });
    assert.equal(first.inputFingerprint, second.inputFingerprint);
    assert.equal(first.inputFingerprint.length, 64);
    assert.deepEqual(first.results.map((item) => [item.resultId, item.value, item.status]), second.results.map((item) => [item.resultId, item.value, item.status]));
    assert.equal(first.dataClass, 'synthetic_demo');
    assert.equal(first.engineVersion, '2.0.0');
    assert.equal(first.humanReviewDisposition, 'pending_human_review');
    assert.equal(first.engineeringCompatibility.status, 'undetermined');
    assert.match(first.nonAuthorityStatement, /no process authority/);
    assert.equal(JSON.stringify(first).includes(finding.expectedReadiness), false);
    for (const calculationId of finding.calculationIds) {
      assert.ok(first.results.some((item) => item.formulaId === calculationId), calculationId);
    }
    const errors = validateAgainstFile(path.join(SCHEMA_DIR, 'evaluation-report.schema.json'), first);
    assert.deepEqual(errors, [], errors.join('\n'));
    reports[finding.scenarioId] = first;
  }

  const scenarioA = reports.A;
  assert.equal(gapFields(scenarioA).includes('volumetric_mass_transfer_coefficient'), false);
  assert.ok(scenarioA.results.some((item) => item.formulaId === 'specific_power_input' && item.status === 'calculated'));
  assert.ok(scenarioA.results.some((item) => item.formulaId === 'impeller_tip_speed' && item.status === 'calculated'));
  assert.equal(resultFor(scenarioA, 'volumetric_mass_transfer_coefficient', 'VES-PILOT-500L').status, 'not_applicable');
  assert.equal(resultFor(scenarioA, 'volumetric_mass_transfer_coefficient', 'VES-PILOT-500L').value, null);
  assert.equal(resultFor(scenarioA, 'oxygen_transfer_rate', 'SLICE-A').value, null);
  assert.equal(resultFor(scenarioA, 'fermentation_yield', 'RUN-PILOT-001').value, null);
  assert.ok(resultFor(scenarioA, 'fermentation_yield', 'RUN-PILOT-001').diagnosticCodes.some((code) => code.startsWith('UPSTREAM:')));
  assert.equal(resultFor(scenarioA, 'dissolved_oxygen_balance', 'SLICE-A').value, null);
  assert.equal(scenarioA.comparisons.workingVolume.source.value, 0.35);
  assert.equal(scenarioA.comparisons.workingVolume.target.value, 7);
  assert.equal(scenarioA.comparisons.nominalVolume.source.value, 0.5);
  assert.equal(scenarioA.comparisons.nominalVolume.target.value, 10);
  assert.equal(scenarioA.comparisons.nameplateQuotient.value, 20);
  assert.equal(scenarioA.comparisons.nameplateQuotient.isWorkingVolumeComparison, false);

  const scenarioB = reports.B;
  const scenarioBGaps = gapFields(scenarioB);
  assert.ok(scenarioBGaps.includes('volumetric_mass_transfer_coefficient'));
  assert.ok(scenarioBGaps.includes('declared_oxygen_transfer_rate'));
  assert.equal(resultFor(scenarioB, 'specific_power_input', 'VES-PILOT-500L').status, 'calculated');
  assert.equal(resultFor(scenarioB, 'heat_removal_comparison', 'SLICE-B').value, null);
  const sliceBCooling = scenarioB.reportedEvidence.find((item) => item.contextId === 'SLICE-B' && item.field === 'cooling_duty');
  assert.equal(sliceBCooling.value, 70000);

  const scenarioC = reports.C;
  assert.ok(gapFields(scenarioC).includes('cooling_duty'));
  const sliceCCooling = scenarioC.reportedEvidence.find((item) => item.contextId === 'SLICE-C' && item.field === 'cooling_duty');
  assert.equal(sliceCCooling.value, null);
  assert.equal(JSON.stringify(resultFor(scenarioC, 'heat_removal_comparison', 'SLICE-C')).includes('10000'), false);

  const scenarioD = reports.D;
  assert.deepEqual(scenarioD.feedstockSpread.observations.map((item) => item.value), [510, 470, 540]);
  assert.equal(scenarioD.feedstockSpread.causalLinkToPilotOutcomes, null);
  assert.ok(gapFields(scenarioD).includes('downstream_processing_capacity'));

  const mutated = structuredClone(packet);
  const pilot = mutated.vessels.find((item) => item.id === 'VES-PILOT-500L');
  const working = pilot.measurements.find((item) => item.quantityKind === 'working_volume');
  working.quantity.value = 0.36;
  const changed = evaluatePacket({
    packet: mutated,
    selection: selectionForScenario('A'),
    asOf: null
  });
  assert.notEqual(changed.inputFingerprint, scenarioA.inputFingerprint);
  assert.equal(
    resultFor(changed, 'impeller_tip_speed', 'VES-PILOT-500L').value,
    resultFor(scenarioA, 'impeller_tip_speed', 'VES-PILOT-500L').value
  );
  assert.notEqual(
    resultFor(changed, 'specific_power_input', 'VES-PILOT-500L').value,
    resultFor(scenarioA, 'specific_power_input', 'VES-PILOT-500L').value
  );
  assert.equal(
    resultFor(changed, 'impeller_tip_speed', 'VES-MFG-10000L').value,
    resultFor(scenarioA, 'impeller_tip_speed', 'VES-MFG-10000L').value
  );

  const corrupt = evaluatePacket({ packet: { campaign: { id: 'PF-PROT-001' } }, selection: selectionForScenario('A'), asOf: null });
  assert.equal(corrupt.results.length, 0);
  assert.ok(corrupt.diagnostics.some((item) => item.severity === 'error'));

  const cross = evaluatePacket({
    packet,
    selection: { ...selectionForScenario('A'), campaignId: 'OTHER-CAMPAIGN' },
    asOf: null
  });
  assert.equal(cross.results.length, 0);
  assert.ok(cross.diagnostics.some((item) => item.code === 'CROSS_CAMPAIGN_REF'));
});
