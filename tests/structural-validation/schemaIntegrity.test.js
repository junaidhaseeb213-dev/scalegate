'use strict';

// Structural checks for the S1 fixture.
// DATA-001 unique identifiers.
// DATA-007 synthetic_demo labelling on every domain record.
// DATA-010 references between campaign, vessels, runs, lots, and evidence.

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  SAMPLE_FILES,
  SCHEMA_FILES,
  SCHEMA_VERSION,
  DATA_CLASS,
  CAMPAIGN_ID,
  HOST_PRODUCT_ID,
  HOST_ID,
  PRODUCT_ID,
  STRAIN_ID,
  DESIGN_BASIS_ID,
  DOWNSTREAM_ID,
  SHARED_LOT_ID,
  VESSELS,
  DOMAIN_ENTITIES,
  NON_AUTHORITY_SENTENCE,
  CALCULATIONS,
  PILOT_FRAME
} = require('../lib/constants');
const { validateAgainstFile } = require('../lib/schemaValidator');
const {
  loadDataset,
  domainEntries,
  collectIds,
  walkObjects,
  SCHEMA_DIR,
  DOCS_DIR
} = require('../lib/loadDataset');

function assertValid(schemaFile, data, label) {
  const errors = validateAgainstFile(path.join(SCHEMA_DIR, schemaFile), data);
  assert.deepEqual(errors, [], `${label} schema errors:\n${errors.join('\n')}`);
}

test('schema files are present, versioned, and parse as JSON', () => {
  const present = fs.readdirSync(SCHEMA_DIR).sort();
  assert.deepEqual(present, [...SCHEMA_FILES].sort());
  for (const fileName of SCHEMA_FILES) {
    const schema = JSON.parse(fs.readFileSync(path.join(SCHEMA_DIR, fileName), 'utf8'));
    assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
    const schemaGeneration = fileName === 'engine-result.schema.json' || fileName === 'evaluation-report.schema.json'
      ? '/s2/'
      : '/s1/';
    assert.ok(schema.$id.includes(schemaGeneration), fileName);
    assert.equal(typeof schema.title, 'string');
    assert.equal(schema.type, 'object');
  }
});

test('sample-data contains only the S1 fixture files', () => {
  const dataset = loadDataset();
  assert.deepEqual(dataset.present, [...SAMPLE_FILES].sort());
});

test('documents validate against their S1 schemas', () => {
  const { documents } = loadDataset();
  assertValid('campaign.schema.json', documents['campaign.json'], 'campaign');
  assertValid('host-product.schema.json', documents['host-product.json'], 'host-product');
  assertValid('downstream-profile.schema.json', documents['downstream-profile.json'], 'downstream');
  assertValid('design-basis.schema.json', documents['design-basis.json'], 'design basis');
  assertValid('expected-findings.schema.json', documents['expected-findings.json'], 'expected findings');
  for (const vessel of documents['vessel-profiles.json'].vessels) {
    assertValid('vessel.schema.json', vessel, vessel.id);
  }
  for (const fileName of ['laboratory-runs.json', 'pilot-runs.json']) {
    for (const run of documents[fileName].runs) {
      assertValid('batch-run.schema.json', run, run.id);
    }
  }
  for (const lot of documents['feedstock-lots.json'].lots) {
    assertValid('feedstock.schema.json', lot, lot.id);
  }
  for (const entry of domainEntries({ documents, raw: {} })) {
    walkObjects(entry.json, (obj) => {
      if (obj.entity === 'measurement') {
        assertValid('measurement.schema.json', obj, obj.id);
      }
      if (obj.entity === 'performance_result') {
        assertValid('performance-result.schema.json', obj, obj.id);
      }
    });
  }
});

test('DATA-001 identifiers are unique and oracle ids stay out of the domain', () => {
  const dataset = loadDataset();
  const domainIds = [];
  for (const entry of domainEntries(dataset)) {
    domainIds.push(...collectIds(entry.json));
  }
  const oracleIds = collectIds(dataset.documents['expected-findings.json']);
  assert.equal(new Set(domainIds).size, domainIds.length, `duplicate domain id in ${domainIds}`);
  assert.equal(new Set(oracleIds).size, oracleIds.length);
  const overlap = oracleIds.filter((id) => domainIds.includes(id));
  assert.deepEqual(overlap, []);
  assert.ok(domainIds.includes(CAMPAIGN_ID));
  assert.ok(domainIds.includes(HOST_ID));
  assert.ok(domainIds.includes(PRODUCT_ID));
  assert.ok(oracleIds.includes('ORACLE-A'));
  assert.ok(oracleIds.includes('ORACLE-FILE-S1'));
});

test('DATA-007 every domain record is labelled synthetic_demo and non-authoritative', () => {
  const dataset = loadDataset();
  for (const { file, obj } of require('../lib/loadDataset').allDomainNodes(dataset)) {
    if (obj.dataClass !== undefined) {
      assert.equal(obj.dataClass, DATA_CLASS, `${file} ${obj.id || obj.entity || 'object'}`);
    }
    if (obj.schemaVersion !== undefined) {
      assert.equal(obj.schemaVersion, SCHEMA_VERSION, file);
    }
    if (obj.validatedIndustrialBenchmark !== undefined) {
      assert.equal(obj.validatedIndustrialBenchmark, false, file);
    }
    if (obj.supportsProcessAuthority !== undefined) {
      assert.equal(obj.supportsProcessAuthority, false, file);
    }
    if (obj.entity !== undefined) {
      assert.ok(DOMAIN_ENTITIES.has(obj.entity), `${file} entity ${obj.entity}`);
    }
    if (obj.id !== undefined) {
      assert.equal(obj.dataClass, DATA_CLASS, `${file} ${obj.id}`);
      assert.equal(obj.validatedIndustrialBenchmark, false, obj.id);
      assert.equal(obj.supportsProcessAuthority, false, obj.id);
      assert.equal(obj.schemaVersion, SCHEMA_VERSION, obj.id);
    }
  }
});

test('DATA-010 campaign, vessel, run, lot, and evidence references resolve', () => {
  const { documents } = loadDataset();
  const campaign = documents['campaign.json'];
  const hostProduct = documents['host-product.json'];
  const vessels = documents['vessel-profiles.json'].vessels;
  const runs = [
    ...documents['laboratory-runs.json'].runs,
    ...documents['pilot-runs.json'].runs
  ];
  const lots = documents['feedstock-lots.json'].lots;
  const vesselIds = new Set(vessels.map((item) => item.id));
  const runIds = new Set(runs.map((item) => item.id));
  const lotIds = new Set(lots.map((item) => item.id));

  assert.equal(campaign.hostProductId, HOST_PRODUCT_ID);
  assert.equal(campaign.hostId, hostProduct.host.id);
  assert.equal(campaign.productId, hostProduct.product.id);
  assert.equal(campaign.strainId, STRAIN_ID);
  assert.equal(hostProduct.host.strainId, STRAIN_ID);
  assert.equal(hostProduct.host.strainDesignationStatus, 'synthetic_demo');
  assert.equal(hostProduct.host.genotype, null);
  assert.equal(campaign.designBasisId, documents['design-basis.json'].id);
  assert.equal(campaign.designBasisId, DESIGN_BASIS_ID);
  assert.equal(campaign.contextVesselId, VESSELS.lab.id);
  assert.equal(campaign.sourceVesselId, VESSELS.pilot.id);
  assert.equal(campaign.targetVesselId, VESSELS.mfg.id);
  assert.ok(vesselIds.has(campaign.contextVesselId));
  assert.ok(vesselIds.has(campaign.sourceVesselId));
  assert.ok(vesselIds.has(campaign.targetVesselId));
  assert.equal(campaign.nominalNameplateQuotient.value, 20);
  assert.equal(documents['manufacturing-target.json'].vesselId, VESSELS.mfg.id);
  assert.equal(documents['downstream-profile.json'].id, DOWNSTREAM_ID);
  assert.equal(documents['downstream-profile.json'].productId, PRODUCT_ID);

  for (const run of runs) {
    assert.equal(run.campaignId, CAMPAIGN_ID);
    assert.ok(vesselIds.has(run.vesselId), run.id);
    assert.ok(lotIds.has(run.feedstockLotId), run.id);
    assert.equal(run.feedstockLotId, SHARED_LOT_ID);
    assert.equal(run.startedAt, null);
    assert.equal(run.endedAt, null);
  }
  assert.equal(documents['pilot-runs.json'].runs.length, 3);
  for (const run of documents['pilot-runs.json'].runs) {
    assert.equal(run.vesselId, VESSELS.pilot.id);
    assert.equal(run.comparabilityGroup, PILOT_FRAME);
    assert.equal(run.runRole, 'comparable_pilot');
  }

  const designBasis = documents['design-basis.json'];
  assert.equal(designBasis.contextVesselId, VESSELS.lab.id);
  assert.equal(designBasis.sourceVesselId, VESSELS.pilot.id);
  assert.equal(designBasis.targetVesselId, VESSELS.mfg.id);
  assert.equal(
    designBasis.criteria.filter((item) => item.criterionKind === 'calculation').length,
    CALCULATIONS.length
  );

  for (const entry of domainEntries(loadDataset())) {
    walkObjects(entry.json, (obj) => {
      if (obj.entity !== 'measurement') {
        return;
      }
      assert.equal(obj.campaignId, CAMPAIGN_ID, obj.id);
      assert.equal(obj.evidence.subjectId, obj.id, obj.id);
      assert.equal(obj.evidence.subjectType, 'measurement', obj.id);
      if (obj.vesselId !== null) {
        assert.ok(vesselIds.has(obj.vesselId), obj.id);
      }
      if (obj.batchRunId !== null) {
        assert.ok(runIds.has(obj.batchRunId), obj.id);
      }
      if (obj.lotId !== null) {
        assert.ok(lotIds.has(obj.lotId), obj.id);
      }
      if (obj.scenarioId !== null) {
        assert.ok(['A', 'B', 'C'].includes(obj.scenarioId), obj.id);
      }
    });
  }
});

test('S0 and S1 documents carry the contract tokens', () => {
  const requiredDocs = [
    'product-charter.md',
    'problem-definition.md',
    'user-workflow.md',
    'assumptions-and-boundaries.md',
    'process-model.md',
    'engineering-data-dictionary.md',
    'calculation-register.md',
    'scale-up-design-basis.md',
    'dataset-documentation.md'
  ];
  for (const fileName of requiredDocs) {
    assert.ok(fs.existsSync(path.join(DOCS_DIR, fileName)), fileName);
  }
  const charter = fs.readFileSync(path.join(DOCS_DIR, 'product-charter.md'), 'utf8');
  assert.ok(charter.includes(NON_AUTHORITY_SENTENCE));
  assert.ok(charter.includes('INSUFFICIENT_EVIDENCE'));
  assert.ok(charter.includes('CONDITIONAL'));
  assert.ok(charter.includes('READY_FOR_ENGINEERING_REVIEW'));
  assert.ok(charter.includes('U/mL'));
  assert.ok(charter.includes('DEMO-BS-PROT-01'));
  assert.ok(charter.includes('synthetic_demo'));
  for (const name of [
    'Mixing and power',
    'Oxygen transfer',
    'Heat removal',
    'Activity-basis performance',
    'Feedstock and downstream fit'
  ]) {
    assert.ok(charter.includes(name), name);
  }
  const register = fs.readFileSync(path.join(DOCS_DIR, 'calculation-register.md'), 'utf8');
  for (const calc of CALCULATIONS) {
    assert.ok(register.includes(calc.id), calc.id);
  }
  const dictionary = fs.readFileSync(path.join(DOCS_DIR, 'engineering-data-dictionary.md'), 'utf8');
  for (const heading of [
    'Campaign',
    'Host/product',
    'Vessel',
    'Batch run',
    'Measurement',
    'Performance result',
    'Feedstock lot',
    'Downstream profile',
    'Scale-up design basis',
    'Evidence record',
    'Expected finding'
  ]) {
    assert.ok(dictionary.includes(heading), heading);
  }
  const datasetDoc = fs.readFileSync(path.join(DOCS_DIR, 'dataset-documentation.md'), 'utf8');
  for (let index = 1; index <= 10; index += 1) {
    const ruleId = `DATA-${String(index).padStart(3, '0')}`;
    assert.ok(datasetDoc.includes(ruleId), ruleId);
  }
  assert.ok(datasetDoc.includes('Scenario A'));
  assert.ok(datasetDoc.includes('Scenario B'));
  assert.ok(datasetDoc.includes('Scenario C'));
  assert.ok(datasetDoc.includes('Scenario D'));
});
