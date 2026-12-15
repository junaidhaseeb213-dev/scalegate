'use strict';

// DATA-006 structural isolation.
// Domain JSON may describe evidence. It may not carry oracle keys or verdict tokens.
// The check looks at every object, including collection roots and the manufacturing target.

const FORBIDDEN_KEYS = [
  'expectedReadiness',
  'expectedEvidenceGaps',
  'expectedCalculationExecution',
  'testOnly'
];

const FORBIDDEN_PREFIXES = [
  'ORACLE-',
  'INSUFFICIENT_EVIDENCE',
  'CONDITIONAL',
  'READY_FOR_ENGINEERING_REVIEW'
];

function forbiddenString(text) {
  return FORBIDDEN_PREFIXES.some((prefix) => text === prefix || text.startsWith(prefix));
}

function findOracleLeaks(value, path = '$', leaks = []) {
  if (typeof value === 'string') {
    if (forbiddenString(value)) {
      leaks.push({ path, value });
    }
    return leaks;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => findOracleLeaks(item, `${path}[${index}]`, leaks));
    return leaks;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.includes(key)) {
        leaks.push({ path: `${path}.${key}`, value: key });
      }
      findOracleLeaks(child, `${path}.${key}`, leaks);
    }
  }
  return leaks;
}

module.exports = {
  findOracleLeaks,
  FORBIDDEN_KEYS,
  FORBIDDEN_PREFIXES
};
