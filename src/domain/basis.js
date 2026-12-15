// S2.1 basis checks.
// Two quantities can share an SI dimension and still mean different things.
// normalizeTypedQuantity asks for one dimension and one physical role.
// It returns a canonical number only when the caller's role is compatible.
// It does not evaluate P/V, tip speed, oxygen transfer, productivity, yield, or heat.

import { canonicalUnitFor, normalizeQuantity } from './units.js';

const FAMILIES = [
  {
    id: 'volume_role',
    groups: [
      ['working_volume'],
      ['nominal_volume'],
      ['total_volume']
    ]
  },
  {
    id: 'power_role',
    // ungassed_power is the S1 impeller-power basis. It may be used as shaft power.
    // Nameplate, rated electrical power, and gassed power may not.
    groups: [
      ['shaft_power', 'impeller_power', 'ungassed_power'],
      ['rated_electrical_power', 'nameplate_power'],
      ['gassed_power']
    ]
  },
  {
    id: 'assay_role',
    groups: [
      ['enzyme_activity'],
      ['protein_mass_concentration']
    ]
  },
  {
    id: 'mass_identity',
    groups: [
      ['oxygen_mass'],
      ['substrate_mass'],
      ['biomass_dry_mass'],
      ['biomass_wet_mass']
    ]
  },
  {
    id: 'pressure_role',
    groups: [
      ['pressure_gauge'],
      ['pressure_absolute']
    ]
  },
  {
    id: 'temperature_role',
    groups: [
      ['temperature_absolute'],
      ['temperature_difference']
    ]
  },
  {
    id: 'duty_role',
    groups: [
      ['rated_duty'],
      ['calculated_duty'],
      ['process_demand']
    ]
  }
];

const ROLE_DIMENSION = {
  working_volume: 'volume',
  nominal_volume: 'volume',
  total_volume: 'volume',
  shaft_power: 'power',
  impeller_power: 'power',
  ungassed_power: 'power',
  gassed_power: 'power',
  rated_electrical_power: 'power',
  nameplate_power: 'power',
  enzyme_activity: 'enzyme_activity_concentration',
  protein_mass_concentration: 'mass_concentration',
  pressure_gauge: 'pressure',
  pressure_absolute: 'pressure',
  temperature_absolute: 'temperature_absolute',
  temperature_difference: 'temperature_difference',
  rated_duty: 'power',
  calculated_duty: 'power',
  process_demand: 'power'
};

const MASS_ROLES = new Set([
  'oxygen_mass',
  'substrate_mass',
  'biomass_dry_mass',
  'biomass_wet_mass'
]);

const MASS_DIMENSIONS = new Set([
  'mass',
  'mass_concentration',
  'mass_volumetric_rate'
]);

const ROLE_INDEX = new Map();

for (const family of FAMILIES) {
  family.groups.forEach((group, groupIndex) => {
    for (const role of group) {
      if (ROLE_INDEX.has(role)) {
        throw new Error(`Basis role ${role} is registered more than once.`);
      }
      ROLE_INDEX.set(role, { role, family: family.id, group: groupIndex });
    }
  });
}

function sourceRefOf(input) {
  return input && typeof input.sourceRef === 'string' ? input.sourceRef : null;
}

function fail(code, message, sourceRef) {
  return {
    ok: false,
    code,
    message: sourceRef ? `${message} Source: ${sourceRef}.` : message,
    sourceRef: sourceRef ?? null
  };
}

function collectRoles(record) {
  const roles = [];
  if (record && typeof record.quantityKind === 'string' && record.quantityKind.length > 0) {
    roles.push(record.quantityKind);
  }
  if (record && typeof record.basis === 'string' && record.basis.length > 0 && record.basis !== record.quantityKind) {
    roles.push(record.basis);
  }
  return roles;
}

function sameGroup(left, right) {
  return left.family === right.family && left.group === right.group;
}

function lookupRoles(roles, sourceRef) {
  const resolved = [];
  const unknown = [];
  for (const role of roles) {
    const meta = ROLE_INDEX.get(role);
    if (!meta) {
      unknown.push(role);
    } else {
      resolved.push(meta);
    }
  }
  if (unknown.length > 0) {
    return fail('UNKNOWN_BASIS', `Unknown quantity kind or basis: ${unknown.join(', ')}.`, sourceRef);
  }
  return { ok: true, resolved };
}

function rolesConflict(resolved, sourceRef) {
  for (let i = 0; i < resolved.length; i += 1) {
    for (let j = i + 1; j < resolved.length; j += 1) {
      if (!sameGroup(resolved[i], resolved[j])) {
        return fail(
          'BASIS_MISMATCH',
          `${resolved[i].role} and ${resolved[j].role} are not the same physical basis.`,
          sourceRef
        );
      }
    }
  }
  return null;
}

function assayGate(inputRoles, expectedRoles, assayConversion) {
  const inputMeta = inputRoles.map((role) => ROLE_INDEX.get(role));
  const expectedMeta = expectedRoles.map((role) => ROLE_INDEX.get(role));
  const crossesAssay = inputMeta.some((left) => expectedMeta.some((right) => (
    left.family === 'assay_role' && right.family === 'assay_role' && !sameGroup(left, right)
  )));
  if (!crossesAssay) {
    return { crosses: false, valid: false };
  }
  const valid = Boolean(assayConversion)
    && assayConversion.validated === true
    && typeof assayConversion.factor === 'number'
    && Number.isFinite(assayConversion.factor)
    && assayConversion.factor > 0
    && typeof assayConversion.sourceRef === 'string'
    && assayConversion.sourceRef.length > 0;
  return { crosses: true, valid };
}

/**
 * Normalize a quantity onto `expectedSpec.dimension` when its role matches.
 *
 * `expectedSpec` requires `dimension` and at least one of `quantityKind` or `basis`.
 * `input` requires `value`, `unit`, and at least one of `quantityKind` or `basis`.
 * Enzyme activity and protein mass convert only when `assayConversion` is
 * `{ factor, validated: true, sourceRef }`. A missing or unvalidated factor is blocked.
 * The input object is not modified, and a rejection does not include a converted number.
 */
export function normalizeTypedQuantity(input, expectedSpec) {
  if (!input || typeof input !== 'object') {
    return fail('INVALID_QUANTITY', 'A typed quantity object is required.', null);
  }
  if (!expectedSpec || typeof expectedSpec !== 'object') {
    return fail('INVALID_SPEC', 'expectedSpec is required.', sourceRefOf(input));
  }
  const sourceRef = sourceRefOf(input);
  if (typeof expectedSpec.dimension !== 'string' || expectedSpec.dimension.length === 0) {
    return fail('INVALID_SPEC', 'expectedSpec.dimension is required.', sourceRef);
  }
  if (canonicalUnitFor(expectedSpec.dimension) === null) {
    return fail('INVALID_SPEC', `Unknown dimension ${expectedSpec.dimension}.`, sourceRef);
  }

  const parsed = normalizeQuantity({ value: input.value, unit: input.unit, sourceRef });
  if (!parsed.ok) {
    return {
      ok: false,
      code: parsed.code,
      message: parsed.message,
      sourceRef: parsed.sourceRef ?? null
    };
  }

  const inputRoles = collectRoles(input);
  const expectedRoles = collectRoles(expectedSpec);
  if (expectedRoles.length === 0) {
    return fail('INVALID_SPEC', 'expectedSpec needs a quantityKind or basis.', sourceRef);
  }
  if (inputRoles.length === 0) {
    return fail('BASIS_REQUIRED', 'A typed quantity needs quantityKind or basis. The unit alone does not choose one.', sourceRef);
  }

  const inputLookup = lookupRoles(inputRoles, sourceRef);
  if (!inputLookup.ok) {
    return inputLookup;
  }
  const expectedLookup = lookupRoles(expectedRoles, sourceRef);
  if (!expectedLookup.ok) {
    return expectedLookup;
  }
  const inputConflict = rolesConflict(inputLookup.resolved, sourceRef);
  if (inputConflict) {
    return inputConflict;
  }
  const expectedConflict = rolesConflict(expectedLookup.resolved, sourceRef);
  if (expectedConflict) {
    return expectedConflict;
  }

  const gate = assayGate(inputRoles, expectedRoles, expectedSpec.assayConversion);
  if (gate.crosses && !gate.valid) {
    return fail(
      'ASSAY_CONVERSION_BLOCKED',
      `Enzyme activity and protein mass concentration are not converted without a validated assay-specific factor and its sourceRef. ${input.unit} and the requested ${expectedSpec.dimension} stay distinct.`,
      sourceRef
    );
  }

  if (!gate.crosses) {
    for (const left of inputLookup.resolved) {
      for (const right of expectedLookup.resolved) {
        if (!sameGroup(left, right)) {
          return fail(
            'BASIS_MISMATCH',
            `${left.role} cannot be used as ${right.role}. Matching units do not make these bases interchangeable.`,
            sourceRef
          );
        }
      }
    }
  }

  const roles = [...inputRoles, ...expectedRoles];
  for (const role of roles) {
    const implied = ROLE_DIMENSION[role];
    if (gate.crosses) {
      continue;
    }
    if (implied && implied !== expectedSpec.dimension) {
      return fail('DIMENSION_MISMATCH', `${role} belongs to dimension ${implied}, not ${expectedSpec.dimension}.`, sourceRef);
    }
    if (MASS_ROLES.has(role) && !MASS_DIMENSIONS.has(expectedSpec.dimension)) {
      return fail('DIMENSION_MISMATCH', `${role} must stay on a mass, mass-concentration, or mass-rate dimension.`, sourceRef);
    }
  }

  if (gate.crosses) {
    const inputDimension = ROLE_DIMENSION[inputRoles[0]];
    const expectedDimension = ROLE_DIMENSION[expectedRoles[0]];
    if (parsed.dimension !== inputDimension || expectedSpec.dimension !== expectedDimension) {
      return fail(
        'DIMENSION_MISMATCH',
        `Assay conversion from ${inputDimension} must target ${expectedDimension}.`,
        sourceRef
      );
    }
    const normalizedValue = parsed.normalizedValue * expectedSpec.assayConversion.factor;
    if (!Number.isFinite(normalizedValue)) {
      return fail('NON_FINITE', 'Assay conversion produced a non-finite value.', sourceRef);
    }
    return {
      ok: true,
      original: { value: input.value, unit: input.unit },
      normalizedValue,
      canonicalUnit: canonicalUnitFor(expectedDimension),
      dimension: expectedDimension,
      quantityKind: input.quantityKind ?? null,
      basis: input.basis ?? null,
      sourceRef,
      assayConversion: {
        factor: expectedSpec.assayConversion.factor,
        validated: true,
        sourceRef: expectedSpec.assayConversion.sourceRef
      }
    };
  }

  const typed = normalizeQuantity(
    { value: input.value, unit: input.unit, sourceRef },
    { dimension: expectedSpec.dimension }
  );
  if (!typed.ok) {
    return {
      ok: false,
      code: typed.code,
      message: typed.message,
      sourceRef: typed.sourceRef ?? null
    };
  }
  return {
    ok: true,
    original: { value: input.value, unit: input.unit },
    normalizedValue: typed.normalizedValue,
    canonicalUnit: typed.canonicalUnit,
    dimension: typed.dimension,
    quantityKind: input.quantityKind ?? null,
    basis: input.basis ?? null,
    sourceRef
  };
}
