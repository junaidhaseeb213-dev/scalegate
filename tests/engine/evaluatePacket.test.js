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
  assert.equal(source.includes("|| 'D'"), false);
  assert.equal(resolver.includes('getText'), false);
  assert.equal(resolver.includes('console.log'), false);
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
    assert.match(first.inputFingerprint, /^[a-f0-9]{64}$/);
    for (const result of first.results) {
      assert.match(result.inputFingerprint, /^[a-f0-9]{64}$/, result.resultId);
    }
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

function duplicateMeasurement(record, kind, value) {
  const original = record.measurements.find((item) => item.quantityKind === kind);
  const copy = structuredClone(original);
  copy.id = `${original.id}-alt`;
  copy.quantity.value = value;
  copy.quantity.sourceRef = `${original.quantity.sourceRef}-alt`;
  if (copy.evidence) {
    copy.evidence.id = `${copy.evidence.id}-alt`;
    copy.evidence.subjectId = copy.id;
    copy.evidence.sourceRef = copy.quantity.sourceRef;
  }
  record.measurements.push(copy);
  return copy;
}

test('a missing nameplate quotient returns a diagnostic report', async () => {
  const { evaluatePacket } = await import('../../src/engine/evaluatePacket.js');
  const { validatePacket } = await import('../../src/domain/validatePacket.js');
  const { packetFromDocuments, selectionForScenario } = await import('../../src/engine/scenarioPacket.js');
  const packet = packetFromDocuments(loadDataset().documents);
  delete packet.designBasis.nominalNameplateQuotient;
  const validation = validatePacket(packet);
  assert.equal(validation.ok, false);
  assert.ok(validation.diagnostics.some((item) => item.code === 'INVALID_NAMEPLATE_QUOTIENT'));
  const report = evaluatePacket({
    packet,
    selection: selectionForScenario('A'),
    asOf: null
  });
  assert.equal(report.results.length, 0);
  assert.ok(report.diagnostics.some((item) => item.code === 'INVALID_NAMEPLATE_QUOTIENT'));
  assert.equal(report.comparisons.nameplateQuotient.value, null);
  const malformed = structuredClone(packetFromDocuments(loadDataset().documents));
  malformed.designBasis.nominalNameplateQuotient = { value: '20', unit: 'm3/m3', basis: 'nominal_nameplate' };
  const malformedReport = evaluatePacket({
    packet: malformed,
    selection: selectionForScenario('A'),
    asOf: null
  });
  assert.equal(malformedReport.results.length, 0);
  assert.ok(malformedReport.diagnostics.some((item) => item.code === 'INVALID_NAMEPLATE_QUOTIENT'));
});

test('duplicate kLa and cooling duty stay unresolved', async () => {
  const { evaluatePacket } = await import('../../src/engine/evaluatePacket.js');
  const { packetFromDocuments, selectionForScenario } = await import('../../src/engine/scenarioPacket.js');
  const klaPacket = packetFromDocuments(loadDataset().documents);
  const pilot = klaPacket.vessels.find((item) => item.id === 'VES-PILOT-500L');
  const klaCopy = duplicateMeasurement(pilot, 'volumetric_mass_transfer_coefficient', 9);
  const klaReport = evaluatePacket({
    packet: klaPacket,
    selection: selectionForScenario('A'),
    asOf: null
  });
  const pilotOtr = resultFor(klaReport, 'oxygen_transfer_rate', 'VES-PILOT-500L');
  const pilotOur = resultFor(klaReport, 'oxygen_uptake_rate', 'VES-PILOT-500L');
  assert.equal(pilotOtr.status, 'invalid_inputs');
  assert.equal(pilotOtr.value, null);
  assert.ok(pilotOtr.diagnosticCodes.includes('AMBIGUOUS_SELECTION'));
  assert.ok(pilotOtr.diagnosticCodes.includes(`AMBIGUOUS_CANDIDATE:${klaCopy.id}`));
  assert.equal(JSON.stringify(pilotOtr.inputs).includes('"value":9'), false);
  assert.equal(pilotOur.status, 'missing_inputs');
  assert.equal(pilotOur.diagnosticCodes.includes('AMBIGUOUS_SELECTION'), false);
  const balance = resultFor(klaReport, 'dissolved_oxygen_balance', 'VES-PILOT-500L');
  assert.equal(balance.status, 'invalid_inputs');
  assert.ok(balance.diagnosticCodes.includes('AMBIGUOUS_SELECTION'));

  const coolingPacket = packetFromDocuments(loadDataset().documents);
  const slice = coolingPacket.manufacturingTarget.scenarios.find((item) => item.scenarioId === 'A');
  const coolingCopy = duplicateMeasurement(slice, 'cooling_duty', 1);
  const coolingReport = evaluatePacket({
    packet: coolingPacket,
    selection: selectionForScenario('A'),
    asOf: null
  });
  const heat = coolingReport.results.filter((item) => item.formulaId === 'heat_removal_comparison' && item.contextId === 'SLICE-A');
  const difference = heat.find((item) => item.resultId.includes('difference'));
  const model = heat.find((item) => item.resultId.includes('model'));
  assert.equal(difference.status, 'invalid_inputs');
  assert.equal(difference.value, null);
  assert.ok(difference.diagnosticCodes.includes('AMBIGUOUS_SELECTION'));
  assert.ok(difference.diagnosticCodes.includes(`AMBIGUOUS_CANDIDATE:${coolingCopy.id}`));
  assert.equal(model.status, 'missing_inputs');
  assert.equal(model.diagnosticCodes.includes('AMBIGUOUS_SELECTION'), false);
  const reported = coolingReport.reportedEvidence.filter((item) => item.contextId === 'SLICE-A' && item.field === 'cooling_duty');
  assert.equal(reported.length, 2);
  assert.ok(reported.every((item) => item.role === 'reported_evidence'));
  assert.equal(reported.some((item) => item.basis === 'vessel_duty'), true);
});

test('duplicate impeller power blocks only pilot P/V', async () => {
  const { evaluatePacket } = await import('../../src/engine/evaluatePacket.js');
  const { packetFromDocuments, selectionForScenario } = await import('../../src/engine/scenarioPacket.js');
  const packet = packetFromDocuments(loadDataset().documents);
  const baseline = evaluatePacket({
    packet: packetFromDocuments(loadDataset().documents),
    selection: selectionForScenario('A'),
    asOf: null
  });
  const pilot = packet.vessels.find((item) => item.id === 'VES-PILOT-500L');
  const powerCopy = duplicateMeasurement(pilot, 'impeller_power', 9999);
  const report = evaluatePacket({
    packet,
    selection: selectionForScenario('A'),
    asOf: null
  });
  const pilotPower = resultFor(report, 'specific_power_input', 'VES-PILOT-500L');
  const pilotTip = resultFor(report, 'impeller_tip_speed', 'VES-PILOT-500L');
  const targetPower = resultFor(report, 'specific_power_input', 'VES-MFG-10000L');
  assert.equal(pilotPower.status, 'invalid_inputs');
  assert.equal(pilotPower.value, null);
  assert.ok(pilotPower.diagnosticCodes.includes('AMBIGUOUS_SELECTION'));
  assert.ok(pilotPower.diagnosticCodes.includes(`AMBIGUOUS_CANDIDATE:${powerCopy.id}`));
  assert.equal(pilotTip.status, 'calculated');
  assert.equal(pilotTip.value, resultFor(baseline, 'impeller_tip_speed', 'VES-PILOT-500L').value);
  assert.equal(targetPower.status, 'calculated');
  assert.equal(targetPower.value, resultFor(baseline, 'specific_power_input', 'VES-MFG-10000L').value);
  assert.ok(report.results.length > 0);
  assert.ok(report.diagnostics.some((item) => item.code === 'AMBIGUOUS_SELECTION'));
});

test('a slice-less selection is not relabeled as scenario D', async () => {
  const { evaluatePacket } = await import('../../src/engine/evaluatePacket.js');
  const { packetFromDocuments, selectionForScenario } = await import('../../src/engine/scenarioPacket.js');
  const source = fs.readFileSync(path.join('src', 'engine', 'evaluatePacket.js'), 'utf8');
  const quality = fs.readFileSync(path.join('src', 'engine', 'quality.js'), 'utf8');
  assert.equal(source.includes("|| 'D'"), false);
  assert.equal(quality.includes('This scenario does not select a manufacturing evidence slice'), false);
  const report = evaluatePacket({
    packet: packetFromDocuments(loadDataset().documents),
    selection: selectionForScenario('D'),
    asOf: null
  });
  assert.equal(selectionForScenario('D').manufacturingSliceId, null);
  const text = JSON.stringify(report);
  assert.equal(text.includes('Scenario D'), false);
  assert.equal(text.includes('This scenario does not select a manufacturing evidence slice'), false);
  const oxygen = resultFor(report, 'oxygen_transfer_rate', 'VES-MFG-10000L');
  const heat = report.results.find((item) => item.formulaId === 'heat_removal_comparison' && item.contextId === 'VES-MFG-10000L' && item.resultId.includes('difference'));
  assert.equal(oxygen.status, 'missing_inputs');
  assert.equal(heat.status, 'missing_inputs');
  const bioreactor = report.evidenceCoverage.find((item) => item.dimension === 'bioreactor_engineering_compatibility');
  const oxygenCoverage = bioreactor.items.find((item) => item.field === 'oxygen_transfer_rate');
  const coolingCoverage = bioreactor.items.find((item) => item.field === 'cooling_duty');
  assert.equal(oxygenCoverage.coverage, 'missing');
  assert.equal(coolingCoverage.coverage, 'missing');
  assert.equal(oxygenCoverage.coverage === 'not_applicable', false);
  assert.equal(coolingCoverage.reason.includes('Scenario D'), false);
});

test('cohort evaluation does not invent an analytical method', async () => {
  const { evaluatePacket } = await import('../../src/engine/evaluatePacket.js');
  const { packetFromDocuments, selectionForScenario } = await import('../../src/engine/scenarioPacket.js');
  const packet = packetFromDocuments(loadDataset().documents);
  const selection = {
    ...selectionForScenario('A'),
    cohortRunIds: ['RUN-PILOT-001', 'RUN-PILOT-002', 'RUN-PILOT-003']
  };
  const missing = evaluatePacket({ packet, selection, asOf: null });
  const missingResult = resultFor(missing, 'batch_variability', 'PF-PROT-001');
  assert.equal(missingResult.status, 'missing_inputs');
  assert.ok(missingResult.diagnosticCodes.includes('MISSING_INPUT:analyticalMethod'));
  assert.equal(JSON.stringify(missingResult).includes('broth_supernatant_endpoint'), false);
  assert.equal(JSON.stringify(missingResult).includes('comparable_pilot'), false);

  const mismatched = structuredClone(packet);
  mismatched.runs.find((item) => item.id === 'RUN-PILOT-001').analyticalMethod = 'endpoint-method-a';
  mismatched.runs.find((item) => item.id === 'RUN-PILOT-002').analyticalMethod = 'endpoint-method-b';
  mismatched.runs.find((item) => item.id === 'RUN-PILOT-003').analyticalMethod = 'endpoint-method-a';
  const mismatchReport = evaluatePacket({ packet: mismatched, selection, asOf: null });
  const mismatchResult = resultFor(mismatchReport, 'batch_variability', 'PF-PROT-001');
  assert.equal(mismatchResult.status, 'invalid_inputs');
  assert.ok(mismatchResult.diagnosticCodes.includes('COHORT_METHOD_MISMATCH'));
  assert.notEqual(mismatchResult.status, 'calculated');

  const matched = structuredClone(packet);
  for (const runId of selection.cohortRunIds) {
    matched.runs.find((item) => item.id === runId).analyticalMethod = 'endpoint-method-a';
  }
  const matchedReport = evaluatePacket({ packet: matched, selection, asOf: null });
  const matchedResult = resultFor(matchedReport, 'batch_variability', 'PF-PROT-001');
  assert.equal(matchedResult.status, 'calculated');
  assert.equal(matchedResult.value, 100 * 15 / 135);
});
