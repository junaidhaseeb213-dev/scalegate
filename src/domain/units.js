// S2.1 unit registry.
// Converts a finite { value, unit } onto one canonical scale per dimension.
// It does not evaluate scale-up formulas, and it does not change the caller's object.
//
// canonical = value * factor + offset
// Temperature differences are a separate dimension with offset 0.
// An absolute °C value is the only temperature that adds 273.15.
// Mass and molar scales stay apart until convertUsingMolarMass is called
// with an explicit molar mass. The oxygen figure is not applied on its own.
// Enzyme activity (U) is not a mass. 1 U/mL is 1e6 U/m3 because 1 m3 is 1e6 mL.

const OXYGEN_MOLAR_MASS_KG_PER_MOL = 0.0319988;

// Tokens that look like units but name more than one quantity.
// They are rejected instead of being guessed.
const AMBIGUOUS_UNITS = new Map([
  ['C', 'Bare C is ambiguous (degree Celsius versus coulomb). Use \u00B0C or degC for absolute temperature.'],
  ['F', 'Bare F is ambiguous (degree Fahrenheit versus farad). Fahrenheit is not a registered unit.'],
  ['N', 'Bare N is ambiguous (newton versus rotational speed). Use 1/s, rpm, or 1/min for rotation.'],
  ['bar(g)', 'bar(g) mixes a pressure unit with a gauge basis. Use bar and basis pressure_gauge.'],
  ['bar(a)', 'bar(a) mixes a pressure unit with an absolute basis. Use bar and basis pressure_absolute.'],
  ['barg', 'barg mixes a pressure unit with a gauge basis. Use bar and basis pressure_gauge.'],
  ['bara', 'bara mixes a pressure unit with an absolute basis. Use bar and basis pressure_absolute.'],
  ['kPag', 'kPag mixes a pressure unit with a gauge basis. Use kPa and basis pressure_gauge.'],
  ['kPaa', 'kPaa mixes a pressure unit with an absolute basis. Use kPa and basis pressure_absolute.']
]);

// factor multiplies the original number. offset is added after that multiply.
// 1/min is the S1 spelling of rpm. mol/m3/s and U/mL/h are the S1 spellings
// of mol/(m3*s) and U/(mL*h). Each alias uses the same factor as the listed form.
const DIMENSION_SPECS = [
  ['volume', 'm3', [
    ['m3', 1, 0],
    ['L', 1e-3, 0],
    ['mL', 1e-6, 0]
  ]],
  ['length', 'm', [
    ['m', 1, 0],
    ['cm', 1e-2, 0],
    ['mm', 1e-3, 0]
  ]],
  ['area', 'm2', [
    ['m2', 1, 0],
    ['cm2', 1e-4, 0]
  ]],
  ['time', 's', [
    ['s', 1, 0],
    ['min', 60, 0],
    ['h', 3600, 0]
  ]],
  ['frequency', '1/s', [
    ['1/s', 1, 0],
    ['s-1', 1, 0],
    ['rev/s', 1, 0],
    ['rps', 1, 0],
    ['rpm', 1 / 60, 0],
    ['1/min', 1 / 60, 0],
    ['1/h', 1 / 3600, 0],
    ['h-1', 1 / 3600, 0],
    // rad/s to revolutions per second. This is a unit factor, not tip speed.
    ['rad/s', 1 / (2 * Math.PI), 0]
  ]],
  ['power', 'W', [
    ['W', 1, 0],
    ['kW', 1000, 0]
  ]],
  ['power_density', 'W/m3', [
    ['W/m3', 1, 0],
    ['W/L', 1000, 0],
    ['kW/m3', 1000, 0]
  ]],
  ['velocity', 'm/s', [
    ['m/s', 1, 0]
  ]],
  ['mass', 'kg', [
    ['kg', 1, 0],
    ['g', 1e-3, 0],
    ['mg', 1e-6, 0]
  ]],
  ['mass_concentration', 'kg/m3', [
    ['kg/m3', 1, 0],
    // 1 g/L = 1 kg/m3. This identity is not a protease conversion.
    ['g/L', 1, 0],
    // Dry and wet biomass use the same scale. The basis token keeps them distinct.
    ['g_dry/L', 1, 0],
    ['g_wet/L', 1, 0],
    ['mg/L', 1e-3, 0]
  ]],
  ['specific_mass_rate', 'kg/(kg*s)', [
    ['kg/(kg*s)', 1, 0],
    // 1 mg/(g*h) = 1e-3 kg/(kg*h) = 1e-3/3600 kg/(kg*s).
    ['mg/(g*h)', 1e-3 / 3600, 0],
    ['mg/(g_dry*h)', 1e-3 / 3600, 0],
    ['mg/(g_wet*h)', 1e-3 / 3600, 0],
    ['mg O2/(g_dry*h)', 1e-3 / 3600, 0]
  ]],
  ['mass_volumetric_rate', 'kg/(m3*s)', [
    ['kg/(m3*s)', 1, 0],
    ['g/(L*h)', 1 / 3600, 0],
    ['mg/(L*h)', 1e-3 / 3600, 0]
  ]],
  ['molar_concentration', 'mol/m3', [
    ['mol/m3', 1, 0],
    // 1 mmol/L = 1 mol/m3. Still a molar basis, not a mass basis.
    ['mmol/L', 1, 0]
  ]],
  ['molar_rate', 'mol/(m3*s)', [
    ['mol/(m3*s)', 1, 0],
    ['mol/m3/s', 1, 0],
    ['mmol/(L*h)', 1 / 3600, 0]
  ]],
  ['enzyme_activity_concentration', 'U/m3', [
    ['U/m3', 1, 0],
    ['U/L', 1e3, 0],
    ['U/mL', 1e6, 0]
  ]],
  ['enzyme_volumetric_rate', 'U/(m3*s)', [
    ['U/(m3*s)', 1, 0],
    ['U/(mL*h)', 1e6 / 3600, 0],
    ['U/mL/h', 1e6 / 3600, 0]
  ]],
  ['enzyme_activity_amount', 'U', [
    ['U', 1, 0]
  ]],
  ['enzyme_activity_rate', 'U/s', [
    ['U/s', 1, 0],
    ['U/h', 1 / 3600, 0]
  ]],
  // Activity per substrate mass. 1 U/g = 1000 U/kg. This is not a mass yield.
  ['enzyme_yield', 'U/kg', [
    ['U/kg', 1, 0],
    ['U/g', 1000, 0]
  ]],
  ['temperature_absolute', 'K', [
    ['K', 1, 0],
    ['\u00B0C', 1, 273.15],
    ['degC', 1, 273.15]
  ]],
  ['temperature_difference', 'delta_K', [
    ['delta_K', 1, 0],
    ['K_diff', 1, 0],
    ['delta_C', 1, 0],
    ['delta_degC', 1, 0],
    ['\u0394\u00B0C', 1, 0]
  ]],
  ['heat_transfer_coefficient', 'W/(m2*K)', [
    ['W/(m2*K)', 1, 0],
    ['kW/(m2*K)', 1000, 0]
  ]],
  ['pressure', 'Pa', [
    ['Pa', 1, 0],
    ['kPa', 1e3, 0],
    // Exact registry factors. 1 bar is 1e5 Pa here, not 101325 Pa.
    ['bar', 1e5, 0],
    ['mbar', 1e2, 0]
  ]],
  ['dimensionless', '1', [
    ['1', 1, 0],
    ['dimensionless', 1, 0],
    ['ratio', 1, 0]
  ]]
];

const UNIT_INDEX = new Map();
const REGISTERED = [];

for (const [dimension, canonicalUnit, units] of DIMENSION_SPECS) {
  for (const [unit, factor, offset] of units) {
    if (typeof unit !== 'string' || unit.length === 0) {
      throw new Error('Unit token must be a non-empty string.');
    }
    if (!Number.isFinite(factor) || factor === 0 || !Number.isFinite(offset)) {
      throw new Error(`Unit ${unit} needs a finite non-zero factor and a finite offset.`);
    }
    if (AMBIGUOUS_UNITS.has(unit)) {
      throw new Error(`Unit ${unit} cannot be both registered and ambiguous.`);
    }
    if (UNIT_INDEX.has(unit)) {
      throw new Error(`Unit ${unit} is registered more than once.`);
    }
    const entry = { unit, dimension, canonicalUnit, factor, offset };
    UNIT_INDEX.set(unit, [entry]);
    REGISTERED.push(entry);
  }
}

const MASS_MOLAR_PAIRS = {
  mass_to_molar: {
    mass_concentration: { dimension: 'molar_concentration', canonicalUnit: 'mol/m3' },
    mass_volumetric_rate: { dimension: 'molar_rate', canonicalUnit: 'mol/(m3*s)' }
  },
  molar_to_mass: {
    molar_concentration: { dimension: 'mass_concentration', canonicalUnit: 'kg/m3' },
    molar_rate: { dimension: 'mass_volumetric_rate', canonicalUnit: 'kg/(m3*s)' }
  }
};

// Species labels that must not be fed through the oxygen molar-mass constant.
const NON_OXYGEN_ROLES = new Set([
  'substrate_mass',
  'biomass_dry_mass',
  'biomass_wet_mass',
  'protein_mass_concentration',
  'enzyme_activity'
]);

function sourceRefOf(input) {
  return input && typeof input.sourceRef === 'string' ? input.sourceRef : null;
}

function fail(code, message, input) {
  const sourceRef = sourceRefOf(input);
  return {
    ok: false,
    code,
    message: sourceRef ? `${message} Source: ${sourceRef}.` : message,
    original: input && typeof input === 'object'
      ? { value: input.value, unit: input.unit }
      : undefined,
    sourceRef
  };
}

function dimensionMismatchMessage(unit, actualDimension, expectedDimension) {
  const base = `Unit ${unit} is ${actualDimension} and does not match ${expectedDimension}.`;
  if (
    (actualDimension === 'temperature_absolute' && expectedDimension === 'temperature_difference')
    || (actualDimension === 'temperature_difference' && expectedDimension === 'temperature_absolute')
  ) {
    return `${base} Absolute temperature uses the 273.15 offset. A temperature difference does not.`;
  }
  if (
    (actualDimension === 'mass_concentration' && expectedDimension === 'molar_concentration')
    || (actualDimension === 'molar_concentration' && expectedDimension === 'mass_concentration')
    || (actualDimension === 'mass_volumetric_rate' && expectedDimension === 'molar_rate')
    || (actualDimension === 'molar_rate' && expectedDimension === 'mass_volumetric_rate')
    || (actualDimension === 'mass' && expectedDimension.startsWith('molar'))
    || (actualDimension.startsWith('molar') && expectedDimension === 'mass')
  ) {
    return `${base} Mass and molar bases stay split until convertUsingMolarMass is called with an explicit molar mass.`;
  }
  return base;
}

function resolveUnit(unit) {
  if (typeof unit !== 'string' || unit.length === 0) {
    return { ok: false, code: 'UNKNOWN_UNIT', message: 'The unit is missing or is not a string.' };
  }
  if (AMBIGUOUS_UNITS.has(unit)) {
    return { ok: false, code: 'AMBIGUOUS_UNIT', message: AMBIGUOUS_UNITS.get(unit) };
  }
  const matches = UNIT_INDEX.get(unit);
  if (!matches) {
    return { ok: false, code: 'UNKNOWN_UNIT', message: `Unit ${unit} is not in the S2.1 whitelist.` };
  }
  if (matches.length !== 1) {
    return { ok: false, code: 'AMBIGUOUS_UNIT', message: `Unit ${unit} matches more than one dimension.` };
  }
  return { ok: true, entry: matches[0] };
}

function statedRoles(input) {
  const roles = [];
  if (input && typeof input.quantityKind === 'string' && input.quantityKind.length > 0) {
    roles.push(input.quantityKind);
  }
  if (input && typeof input.basis === 'string' && input.basis.length > 0 && input.basis !== input.quantityKind) {
    roles.push(input.basis);
  }
  return roles;
}

/**
 * Normalize `{ value, unit }` onto the canonical unit of its dimension.
 * `input` is not modified. `expected.dimension` rejects a different dimension.
 */
export function normalizeQuantity(input, expected = {}) {
  if (!input || typeof input !== 'object') {
    return { ok: false, code: 'INVALID_QUANTITY', message: 'A quantity object with value and unit is required.' };
  }
  if (typeof input.value !== 'number' || !Number.isFinite(input.value)) {
    return fail('NON_FINITE', 'The value must be a finite number.', input);
  }
  const resolved = resolveUnit(input.unit);
  if (!resolved.ok) {
    return fail(resolved.code, resolved.message, input);
  }
  const entry = resolved.entry;
  if (expected && expected.dimension && expected.dimension !== entry.dimension) {
    return fail('DIMENSION_MISMATCH', dimensionMismatchMessage(input.unit, entry.dimension, expected.dimension), input);
  }
  if (expected && expected.canonicalUnit && expected.canonicalUnit !== entry.canonicalUnit) {
    return fail('DIMENSION_MISMATCH', `Canonical unit ${expected.canonicalUnit} does not match ${entry.canonicalUnit}.`, input);
  }
  const normalizedValue = (input.value * entry.factor) + entry.offset;
  if (!Number.isFinite(normalizedValue)) {
    return fail('NON_FINITE', 'Normalization produced a non-finite value.', input);
  }
  return {
    ok: true,
    original: { value: input.value, unit: input.unit },
    normalizedValue,
    canonicalUnit: entry.canonicalUnit,
    dimension: entry.dimension,
    sourceRef: sourceRefOf(input)
  };
}

/**
 * Convert `input` into `targetUnit` when both units share a dimension.
 * Affine offsets are applied through the canonical scale, then removed for the target.
 */
export function convertToUnit(input, targetUnit) {
  const normalized = normalizeQuantity(input);
  if (!normalized.ok) {
    return normalized;
  }
  const target = resolveUnit(targetUnit);
  if (!target.ok) {
    return fail(target.code, target.message, input);
  }
  if (target.entry.dimension !== normalized.dimension) {
    return fail('DIMENSION_MISMATCH', dimensionMismatchMessage(targetUnit, target.entry.dimension, normalized.dimension), input);
  }
  const value = (normalized.normalizedValue - target.entry.offset) / target.entry.factor;
  if (!Number.isFinite(value)) {
    return fail('NON_FINITE', 'Unit conversion produced a non-finite value.', input);
  }
  return {
    ok: true,
    original: { value: input.value, unit: input.unit },
    value,
    unit: target.entry.unit,
    normalizedValue: normalized.normalizedValue,
    canonicalUnit: normalized.canonicalUnit,
    dimension: normalized.dimension,
    sourceRef: normalized.sourceRef
  };
}

/**
 * Convert between mass and molar concentration or volumetric rate.
 * `request.molarMassKgPerMol` is required. OXYGEN_MOLAR_MASS_KG_PER_MOL is not assumed.
 * A labelled substrate, biomass, protein, or enzyme quantity is rejected even if that
 * oxygen figure is passed in. An unlabelled quantity converts only because the caller
 * supplied a molar mass.
 */
export function convertUsingMolarMass(input, request = {}) {
  if (!request || typeof request !== 'object') {
    return fail('MOLAR_MASS_REQUIRED', 'Mass and molar bases stay distinct until molarMassKgPerMol and direction are passed.', input);
  }
  if (typeof request.molarMassKgPerMol !== 'number' || !Number.isFinite(request.molarMassKgPerMol)) {
    return fail(
      'MOLAR_MASS_REQUIRED',
      'Mass and molar bases stay distinct until molarMassKgPerMol is passed. The oxygen figure 0.0319988 kg/mol is not applied automatically.',
      input
    );
  }
  if (request.molarMassKgPerMol <= 0) {
    return fail('INVALID_MOLAR_MASS', 'molarMassKgPerMol must be a finite number greater than zero.', input);
  }
  if (request.direction !== 'mass_to_molar' && request.direction !== 'molar_to_mass') {
    return fail('MOLAR_MASS_REQUIRED', 'direction must be mass_to_molar or molar_to_mass.', input);
  }
  const roles = statedRoles(input);
  if (roles.some((role) => NON_OXYGEN_ROLES.has(role))) {
    return fail('BASIS_MISMATCH', 'A molar mass does not relabel substrate, biomass, protein, or enzyme activity as oxygen.', input);
  }
  if (roles.length > 0 && roles.some((role) => role !== 'oxygen_mass')) {
    return fail('BASIS_MISMATCH', 'A labelled molar-mass conversion requires quantityKind or basis oxygen_mass.', input);
  }
  const normalized = normalizeQuantity(input);
  if (!normalized.ok) {
    return normalized;
  }
  const target = MASS_MOLAR_PAIRS[request.direction][normalized.dimension];
  if (!target) {
    return fail('DIMENSION_MISMATCH', `Dimension ${normalized.dimension} has no ${request.direction} molar-mass conversion.`, input);
  }
  const scaled = request.direction === 'mass_to_molar'
    ? normalized.normalizedValue / request.molarMassKgPerMol
    : normalized.normalizedValue * request.molarMassKgPerMol;
  if (!Number.isFinite(scaled)) {
    return fail('NON_FINITE', 'Molar-mass conversion produced a non-finite value.', input);
  }
  return {
    ok: true,
    original: { value: input.value, unit: input.unit },
    normalizedValue: scaled,
    canonicalUnit: target.canonicalUnit,
    dimension: target.dimension,
    molarMassKgPerMol: request.molarMassKgPerMol,
    sourceRef: sourceRefOf(input)
  };
}

/** Copies of the whitelist. Callers cannot edit the registry through this array. */
export function listRegisteredUnits() {
  return REGISTERED.map((entry) => ({ ...entry }));
}

export function canonicalUnitFor(dimension) {
  const found = DIMENSION_SPECS.find((spec) => spec[0] === dimension);
  return found ? found[1] : null;
}

export { OXYGEN_MOLAR_MASS_KG_PER_MOL };
