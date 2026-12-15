'use strict';

// Shared S1 contract for the synthetic demo fixture.
// These numbers are arbitrary consistency checks (for example rpm = rps * 60).
// They are not scale-up recommendations or validated process setpoints.

const SCHEMA_VERSION = 's1.0.0';
const DATA_CLASS = 'synthetic_demo';

const CAMPAIGN_ID = 'PF-PROT-001';
const HOST_PRODUCT_ID = 'HP-DEMO-PF-PROT-001';
const HOST_ID = 'HOST-DEMO-BS-001';
const PRODUCT_ID = 'PROD-DEMO-PROT-001';
const STRAIN_ID = 'DEMO-BS-PROT-01';
const DESIGN_BASIS_ID = 'DB-DEMO-PF-PROT-001';
const DOWNSTREAM_ID = 'DSP-DEMO-PROT-001';
const PILOT_FRAME = 'PILOT-FRAME-001';
const SHARED_LOT_ID = 'FS-LOT-DEMO-001';

const NON_AUTHORITY_SENTENCE =
  'ScaleGate evidence-completeness labels do not approve a process, set an operating limit, release a batch, or establish a validated industrial benchmark.';

const READINESS = {
  INSUFFICIENT_EVIDENCE: 'INSUFFICIENT_EVIDENCE',
  CONDITIONAL: 'CONDITIONAL',
  READY_FOR_ENGINEERING_REVIEW: 'READY_FOR_ENGINEERING_REVIEW'
};

const DIMENSIONS = [
  { id: 'DIM-MIXING', name: 'Mixing and power' },
  { id: 'DIM-OXYGEN', name: 'Oxygen transfer' },
  { id: 'DIM-HEAT', name: 'Heat removal' },
  { id: 'DIM-ACTIVITY', name: 'Activity-basis performance' },
  { id: 'DIM-MATERIALS', name: 'Feedstock and downstream fit' }
];

const CALCULATIONS = [
  {
    id: 'specific_power_input',
    unit: 'W/m3',
    dimensionId: 'DIM-MIXING',
    applicability: 'pilot_to_manufacturing',
    criterionId: 'CRIT-PV'
  },
  {
    id: 'impeller_tip_speed',
    unit: 'm/s',
    dimensionId: 'DIM-MIXING',
    applicability: 'pilot_to_manufacturing',
    criterionId: 'CRIT-TIP'
  },
  {
    id: 'volumetric_mass_transfer_coefficient',
    unit: '1/s',
    dimensionId: 'DIM-OXYGEN',
    applicability: 'pilot_to_manufacturing',
    criterionId: 'CRIT-KLA'
  },
  {
    id: 'oxygen_transfer_rate',
    unit: 'mol/m3/s',
    dimensionId: 'DIM-OXYGEN',
    applicability: 'pilot_to_manufacturing',
    criterionId: 'CRIT-OTR'
  },
  {
    id: 'oxygen_uptake_rate',
    unit: 'mol/m3/s',
    dimensionId: 'DIM-OXYGEN',
    applicability: 'pilot_to_manufacturing',
    criterionId: 'CRIT-OUR'
  },
  {
    id: 'volumetric_productivity',
    unit: 'U/mL/h',
    dimensionId: 'DIM-ACTIVITY',
    applicability: 'pilot_runs',
    criterionId: 'CRIT-PROD'
  },
  {
    id: 'fermentation_yield',
    unit: 'U/g',
    dimensionId: 'DIM-ACTIVITY',
    applicability: 'pilot_runs',
    criterionId: 'CRIT-YIELD'
  },
  {
    id: 'batch_variability',
    unit: '1',
    dimensionId: 'DIM-ACTIVITY',
    applicability: 'pilot_runs',
    criterionId: 'CRIT-VAR'
  },
  {
    id: 'heat_removal_comparison',
    unit: 'W',
    dimensionId: 'DIM-HEAT',
    applicability: 'pilot_to_manufacturing',
    criterionId: 'CRIT-HEAT'
  }
];

// unit is the as-recorded token. canonicalUnit is the S1 storage token.
// equalNumeric means a present number is stored once and is already on the SI scale
// (1 g/L = 1 kg/m3). Activity units are assay-defined and have no SI rewrite.
const QUANTITY_UNITS = {
  nominal_volume: { unit: 'm3', canonicalUnit: 'm3' },
  total_volume: { unit: 'm3', canonicalUnit: 'm3' },
  working_volume: { unit: 'm3', canonicalUnit: 'm3' },
  impeller_diameter: { unit: 'm', canonicalUnit: 'm' },
  rotational_speed: { unit: '1/s', canonicalUnit: '1/s' },
  rotational_speed_rpm: { unit: '1/min', canonicalUnit: '1/min' },
  impeller_power: { unit: 'W', canonicalUnit: 'W' },
  power_number: { unit: '1', canonicalUnit: '1' },
  fluid_density: { unit: 'kg/m3', canonicalUnit: 'kg/m3' },
  volumetric_mass_transfer_coefficient: { unit: '1/s', canonicalUnit: '1/s' },
  oxygen_transfer_rate: { unit: 'mol/m3/s', canonicalUnit: 'mol/m3/s' },
  oxygen_uptake_rate: { unit: 'mol/m3/s', canonicalUnit: 'mol/m3/s' },
  cooling_duty: { unit: 'W', canonicalUnit: 'W' },
  enzyme_activity: { unit: 'U/mL', canonicalUnit: 'U/mL' },
  substrate_mass_concentration: { unit: 'g/L', canonicalUnit: 'kg/m3', equalNumeric: true },
  substrate_mass_fraction: { unit: 'g/kg', canonicalUnit: 'g/kg' },
  moisture_fraction: { unit: '1', canonicalUnit: '1' },
  product_mass_concentration: { unit: 'g/L', canonicalUnit: 'kg/m3', equalNumeric: true },
  downstream_processing_capacity: { unit: 'm3/s', canonicalUnit: 'm3/s' }
};

const VESSELS = {
  lab: {
    id: 'VES-LAB-005L',
    role: 'laboratory_context',
    nominalVolumeLitres: 5,
    totalM3: 0.005,
    workingM3: 0.003,
    diameterM: 0.05,
    rps: 5,
    rpm: 300,
    powerW: 15,
    kla: 0.1,
    otr: 0.02,
    coolingW: 200
  },
  pilot: {
    id: 'VES-PILOT-500L',
    role: 'pilot_source',
    nominalVolumeLitres: 500,
    totalM3: 0.5,
    workingM3: 0.35,
    diameterM: 0.18,
    rps: 3,
    rpm: 180,
    powerW: 400,
    kla: 0.05,
    otr: 0.01,
    coolingW: 4000
  },
  mfg: {
    id: 'VES-MFG-10000L',
    role: 'manufacturing_target',
    nominalVolumeLitres: 10000,
    totalM3: 10,
    workingM3: 7,
    diameterM: 0.6,
    rps: 1.5,
    rpm: 90,
    powerW: 15000,
    kla: 0.03,
    otr: 0.008,
    our: 0.007,
    coolingW: 70000
  }
};

const LAB_RUN = {
  id: 'RUN-LAB-001',
  activity: 80,
  our: 0.015,
  substrateGL: 4
};

const PILOT_RUNS = [
  { id: 'RUN-PILOT-001', activity: 120, our: 0.009, substrateGL: 2.5 },
  { id: 'RUN-PILOT-002', activity: 150, our: 0.01, substrateGL: 3 },
  { id: 'RUN-PILOT-003', activity: 135, our: 0.008, substrateGL: 2 }
];

const LOTS = [
  { id: 'FS-LOT-DEMO-001', substrateGPerKg: 510, moisture: 0.08 },
  { id: 'FS-LOT-DEMO-002', substrateGPerKg: 470, moisture: 0.1 },
  { id: 'FS-LOT-DEMO-003', substrateGPerKg: 540, moisture: 0.07 }
];

const SAMPLE_FILES = [
  'campaign.json',
  'host-product.json',
  'vessel-profiles.json',
  'laboratory-runs.json',
  'pilot-runs.json',
  'manufacturing-target.json',
  'feedstock-lots.json',
  'downstream-profile.json',
  'design-basis.json',
  'expected-findings.json'
];

const SCHEMA_FILES = [
  'campaign.schema.json',
  'host-product.schema.json',
  'vessel.schema.json',
  'batch-run.schema.json',
  'measurement.schema.json',
  'performance-result.schema.json',
  'feedstock.schema.json',
  'downstream-profile.schema.json',
  'design-basis.schema.json',
  'expected-findings.schema.json',
  'engine-result.schema.json',
  'evaluation-report.schema.json'
];

const DOMAIN_ENTITIES = new Set([
  'campaign',
  'host_product',
  'host',
  'product',
  'dataset_collection',
  'vessel',
  'batch_run',
  'measurement',
  'performance_result',
  'evidence_record',
  'feedstock_lot',
  'downstream_profile',
  'downstream_stage',
  'design_basis',
  'design_basis_dimension',
  'design_basis_criterion',
  'manufacturing_target_evidence',
  'scenario_evidence_slice'
]);

module.exports = {
  SCHEMA_VERSION,
  DATA_CLASS,
  CAMPAIGN_ID,
  HOST_PRODUCT_ID,
  HOST_ID,
  PRODUCT_ID,
  STRAIN_ID,
  DESIGN_BASIS_ID,
  DOWNSTREAM_ID,
  PILOT_FRAME,
  SHARED_LOT_ID,
  NON_AUTHORITY_SENTENCE,
  READINESS,
  DIMENSIONS,
  CALCULATIONS,
  QUANTITY_UNITS,
  VESSELS,
  LAB_RUN,
  PILOT_RUNS,
  LOTS,
  SAMPLE_FILES,
  SCHEMA_FILES,
  DOMAIN_ENTITIES
};
