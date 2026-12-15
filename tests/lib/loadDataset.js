'use strict';

// Loads the synthetic fixture from sample-data/.
// Domain files and the expected-findings oracle are kept in separate lists
// so scenario tests can prove the oracle never leaks into evidence.

const fs = require('node:fs');
const path = require('node:path');
const { SAMPLE_FILES } = require('./constants');

const SAMPLE_DIR = path.resolve(__dirname, '../../sample-data');
const SCHEMA_DIR = path.resolve(__dirname, '../../schemas');
const DOCS_DIR = path.resolve(__dirname, '../../docs');

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function loadDataset() {
  const present = fs.readdirSync(SAMPLE_DIR).sort();
  const documents = {};
  const raw = {};
  for (const fileName of SAMPLE_FILES) {
    const filePath = path.join(SAMPLE_DIR, fileName);
    const text = fs.readFileSync(filePath, 'utf8');
    raw[fileName] = text;
    documents[fileName] = JSON.parse(text);
  }
  return { present, documents, raw, sampleDir: SAMPLE_DIR, schemaDir: SCHEMA_DIR, docsDir: DOCS_DIR };
}

function domainEntries(dataset) {
  return SAMPLE_FILES.filter((name) => name !== 'expected-findings.json').map((name) => ({
    name,
    json: dataset.documents[name],
    text: dataset.raw[name]
  }));
}

function walkObjects(value, visit) {
  if (Array.isArray(value)) {
    value.forEach((item) => walkObjects(item, visit));
    return;
  }
  if (value && typeof value === 'object') {
    visit(value);
    for (const child of Object.values(value)) {
      walkObjects(child, visit);
    }
  }
}

function collectIds(value) {
  const ids = [];
  walkObjects(value, (obj) => {
    if (typeof obj.id === 'string') {
      ids.push(obj.id);
    }
  });
  return ids;
}

function collectQuantities(value) {
  const quantities = [];
  walkObjects(value, (obj) => {
    if (
      Object.prototype.hasOwnProperty.call(obj, 'valueKind') &&
      Object.prototype.hasOwnProperty.call(obj, 'qualityStatus') &&
      Object.prototype.hasOwnProperty.call(obj, 'sourceRef') &&
      Object.prototype.hasOwnProperty.call(obj, 'value')
    ) {
      quantities.push(obj);
    }
  });
  return quantities;
}

function collectNumbers(value, instancePath, acc) {
  if (typeof value === 'number') {
    acc.push({ path: instancePath, value });
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectNumbers(item, `${instancePath}[${index}]`, acc));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      collectNumbers(child, `${instancePath}.${key}`, acc);
    }
  }
}

function allDomainNodes(dataset) {
  const nodes = [];
  for (const entry of domainEntries(dataset)) {
    walkObjects(entry.json, (obj) => nodes.push({ file: entry.name, obj }));
  }
  return nodes;
}

function measurementByKind(measurements, quantityKind) {
  const found = measurements.filter((item) => item.quantityKind === quantityKind);
  if (found.length !== 1) {
    throw new Error(`Expected exactly one ${quantityKind} measurement, found ${found.length}`);
  }
  return found[0];
}

module.exports = {
  SAMPLE_DIR,
  SCHEMA_DIR,
  DOCS_DIR,
  readJson,
  loadDataset,
  domainEntries,
  walkObjects,
  collectIds,
  collectQuantities,
  collectNumbers,
  allDomainNodes,
  measurementByKind
};
