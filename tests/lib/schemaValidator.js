'use strict';

// Minimal JSON Schema checker for the S1 fixture.
// It understands the keywords these schema files actually use.
// It does not fetch remote $id values and it adds no npm dependency.

const fs = require('node:fs');
const path = require('node:path');

const schemaCache = new Map();

function loadSchema(filePath) {
  const absolute = path.resolve(filePath);
  if (!schemaCache.has(absolute)) {
    schemaCache.set(absolute, JSON.parse(fs.readFileSync(absolute, 'utf8')));
  }
  return schemaCache.get(absolute);
}

function jsonType(value) {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  return typeof value;
}

function typeMatches(schemaType, value) {
  const allowed = Array.isArray(schemaType) ? schemaType : [schemaType];
  const actual = jsonType(value);
  if (allowed.includes(actual)) {
    return true;
  }
  // JSON Schema "integer" is a number with no fractional part.
  // A plain "number" already accepts integers through the branch above.
  if (allowed.includes('integer') && typeof value === 'number' && Number.isInteger(value)) {
    return true;
  }
  return false;
}

function resolveRef(ref, ctx) {
  const hashIndex = ref.indexOf('#');
  const filePart = hashIndex === -1 ? ref : ref.slice(0, hashIndex);
  const fragment = hashIndex === -1 ? '' : ref.slice(hashIndex + 1);
  let root = ctx.root;
  let file = ctx.file;
  if (filePart) {
    file = path.resolve(path.dirname(ctx.file), filePart);
    root = loadSchema(file);
  }
  let schema = root;
  if (fragment) {
    const parts = fragment.split('/').filter(Boolean).map(decodeURIComponent);
    for (const part of parts) {
      if (!schema || !Object.prototype.hasOwnProperty.call(schema, part)) {
        throw new Error(`Unresolvable $ref "${ref}" from ${ctx.file}`);
      }
      schema = schema[part];
    }
  }
  return { schema, ctx: { file, root } };
}

function validate(schema, data, ctx, instancePath) {
  if (schema.$ref) {
    const resolved = resolveRef(schema.$ref, ctx);
    return validate(resolved.schema, data, resolved.ctx, instancePath);
  }

  const errors = [];
  if (Object.prototype.hasOwnProperty.call(schema, 'const') && data !== schema.const) {
    errors.push(`${instancePath} must be ${JSON.stringify(schema.const)}`);
  }
  if (schema.enum && !schema.enum.some((item) => item === data)) {
    errors.push(`${instancePath} must be one of ${schema.enum.join(', ')}`);
  }
  if (schema.type && !typeMatches(schema.type, data)) {
    errors.push(`${instancePath} has type ${jsonType(data)}, schema allows ${schema.type}`);
    return errors;
  }

  if (typeof data === 'string') {
    if (schema.minLength !== undefined && data.length < schema.minLength) {
      errors.push(`${instancePath} is shorter than ${schema.minLength}`);
    }
    if (schema.pattern && !new RegExp(schema.pattern).test(data)) {
      errors.push(`${instancePath} does not match ${schema.pattern}`);
    }
  }

  if (typeof data === 'number') {
    if (schema.minimum !== undefined && data < schema.minimum) {
      errors.push(`${instancePath} is below minimum ${schema.minimum}`);
    }
    if (schema.exclusiveMinimum !== undefined && data <= schema.exclusiveMinimum) {
      errors.push(`${instancePath} is not above ${schema.exclusiveMinimum}`);
    }
    if (schema.maximum !== undefined && data > schema.maximum) {
      errors.push(`${instancePath} is above maximum ${schema.maximum}`);
    }
  }

  if (jsonType(data) === 'array') {
    if (schema.minItems !== undefined && data.length < schema.minItems) {
      errors.push(`${instancePath} has fewer than ${schema.minItems} items`);
    }
    if (schema.maxItems !== undefined && data.length > schema.maxItems) {
      errors.push(`${instancePath} has more than ${schema.maxItems} items`);
    }
    if (schema.items) {
      data.forEach((item, index) => {
        errors.push(...validate(schema.items, item, ctx, `${instancePath}[${index}]`));
      });
    }
  }

  if (jsonType(data) === 'object') {
    const properties = schema.properties || {};
    const required = schema.required || [];
    for (const key of required) {
      if (!Object.prototype.hasOwnProperty.call(data, key)) {
        errors.push(`${instancePath}.${key} is required`);
      }
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(data)) {
        if (!Object.prototype.hasOwnProperty.call(properties, key)) {
          errors.push(`${instancePath}.${key} is not allowed`);
        }
      }
    }
    for (const [key, subschema] of Object.entries(properties)) {
      if (Object.prototype.hasOwnProperty.call(data, key)) {
        errors.push(...validate(subschema, data[key], ctx, `${instancePath}.${key}`));
      }
    }
  }

  return errors;
}

function validateAgainstFile(schemaPath, data) {
  const file = path.resolve(schemaPath);
  const root = loadSchema(file);
  return validate(root, data, { file, root }, '$');
}

module.exports = {
  validateAgainstFile,
  loadSchema
};
