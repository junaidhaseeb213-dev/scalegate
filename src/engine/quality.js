// Evidence quality for the five ScaleGate dimensions.
// Coverage, engineering compatibility, and human review stay independent.
// Unknown uncertainty stays null. No confidence percentage or traffic-light score is created.
// This module does not orchestrate a packet DAG and does not approve a review.

import { compareQuantities } from './compare.js';
import { evaluateVesselMechanics } from './mechanical.js';
import { evaluateOxygenEvidence } from './oxygen.js';
import { evaluateRunPerformance } from './performance.js';
import { evaluateThermalEvidence } from './thermal.js';

export const SCALE_DIMENSIONS = [
  'biological_and_process_robustness',
  'bioreactor_engineering_compatibility',
  'feedstock_and_material_robustness',
  'downstream_compatibility',
  'industrial_and_economic_feasibility'
];

export const HUMAN_REVIEW_DISPOSITION = 'pending_human_review';

const COVERAGE = ['present_usable', 'missing', 'invalid', 'incompatible', 'not_applicable'];

function item(dimension, field, formulaId, evidenceId, coverage, reason) {
  if (!COVERAGE.includes(coverage)) {
    throw new Error(`Unknown coverage status ${coverage}`);
  }
  return { dimension, field, formulaId, evidenceId, coverage, reason };
}

function measurement(record, kind) {
  return (record && record.measurements || []).find((entry) => entry.quantityKind === kind) || null;
}

function finiteMeasurement(record, kind) {
  const found = measurement(record, kind);
  return Boolean(found && found.quantity && typeof found.quantity.value === 'number' && Number.isFinite(found.quantity.value));
}

function evidenceIdOf(found) {
  if (!found) {
    return null;
  }
  return found.evidence && found.evidence.id ? found.evidence.id : found.id;
}

function rollup(dimension, items) {
  const counts = {
    present_usable: 0,
    missing: 0,
    invalid: 0,
    incompatible: 0,
    not_applicable: 0
  };
  for (const entry of items) {
    counts[entry.coverage] += 1;
  }
  const gaps = items
    .filter((entry) => entry.coverage === 'missing' || entry.coverage === 'invalid' || entry.coverage === 'incompatible')
    .map((entry) => ({
      dimension: entry.dimension,
      field: entry.field,
      formulaId: entry.formulaId,
      evidenceId: entry.evidenceId,
      reason: entry.reason
    }));
  return {
    dimension,
    applicableDenominator: counts.present_usable + counts.missing + counts.invalid + counts.incompatible,
    counts,
    gaps,
    items
  };
}

function approvalState(criterion) {
  if (!criterion || criterion.approval === undefined || criterion.approval === null) {
    return null;
  }
  if (typeof criterion.approval === 'string') {
    return criterion.approval;
  }
  return typeof criterion.approval.state === 'string' ? criterion.approval.state : null;
}

/**
 * Compatibility is undetermined unless the criterion is approved, versioned,
 * applicable, and carries a threshold, comparator, direction, rationale, and source.
 */
export function assessEngineeringCompatibility(criterion, observedValue) {
  const state = approvalState(criterion);
  const approved = state === 'approved';
  const thresholdMissing = !criterion || criterion.threshold === null || criterion.threshold === undefined;
  if (!approved || thresholdMissing) {
    return {
      axis: 'engineering_compatibility',
      status: 'undetermined',
      approvalState: state,
      threshold: criterion ? criterion.threshold : null,
      reason: !approved ? 'approval_not_approved' : 'threshold_null'
    };
  }
  const version = typeof criterion.version === 'string' && criterion.version.length > 0;
  const comparator = criterion.comparator;
  const direction = criterion.direction;
  const rationale = typeof criterion.rationale === 'string' && criterion.rationale.length > 0;
  const source = typeof criterion.source === 'string' && criterion.source.length > 0;
  const applicability = typeof criterion.applicability === 'string' && criterion.applicability.length > 0;
  const comparable = version && rationale && source && applicability && (comparator === '<=' || comparator === '<' || comparator === '>=' || comparator === '>' || comparator === '==') && (direction === 'upper_bound' || direction === 'lower_bound' || direction === 'equal');
  if (!comparable || observedValue === null || observedValue === undefined || typeof observedValue !== 'number' || !Number.isFinite(observedValue)) {
    return {
      axis: 'engineering_compatibility',
      status: 'indeterminate',
      approvalState: state,
      threshold: criterion.threshold,
      reason: 'criterion_or_observation_incomplete'
    };
  }
  const threshold = criterion.threshold;
  let within = false;
  if (comparator === '<=' && direction === 'upper_bound') {
    within = observedValue <= threshold;
  } else if (comparator === '<' && direction === 'upper_bound') {
    within = observedValue < threshold;
  } else if (comparator === '>=' && direction === 'lower_bound') {
    within = observedValue >= threshold;
  } else if (comparator === '>' && direction === 'lower_bound') {
    within = observedValue > threshold;
  } else if (comparator === '==' && direction === 'equal') {
    within = observedValue === threshold;
  } else {
    return {
      axis: 'engineering_compatibility',
      status: 'indeterminate',
      approvalState: state,
      threshold,
      reason: 'comparator_direction_mismatch'
    };
  }
  return {
    axis: 'engineering_compatibility',
    status: within ? 'within_reference' : 'outside_reference',
    approvalState: state,
    threshold,
    reason: null
  };
}

export function governUncertainty(record) {
  if (record && Object.prototype.hasOwnProperty.call(record, 'uncertainty') && record.uncertainty !== undefined) {
    if (record.uncertainty === null) {
      return { uncertainty: null, status: 'uncertainty_not_assessed' };
    }
    return { uncertainty: record.uncertainty, status: 'preserved' };
  }
  return { uncertainty: null, status: 'uncertainty_not_assessed' };
}

function biologicalItems(view) {
  const dimension = 'biological_and_process_robustness';
  const items = [];
  for (const run of view.runs) {
    const activity = measurement(run, 'enzyme_activity');
    const usable = Boolean(activity && activity.quantity && activity.quantity.value !== null && activity.quantity.unit === 'U/mL');
    items.push(item(
      dimension,
      'enzyme_activity',
      null,
      evidenceIdOf(activity),
      usable ? 'present_usable' : 'missing',
      usable ? 'Endpoint enzyme activity is an observation in U/mL.' : 'Endpoint enzyme activity is absent.'
    ));
    const performance = evaluateRunPerformance(run);
    items.push(item(
      dimension,
      'delta_t',
      'volumetric_productivity',
      run.id,
      performance.volumetricProductivity.value === null ? 'missing' : 'present_usable',
      'Elapsed interval is null. A productivity rate is not inferred from the endpoint.'
    ));
    items.push(item(
      dimension,
      'substrate_consumed',
      'fermentation_yield',
      run.id,
      performance.fermentationYield.status === 'missing_inputs' ? 'missing' : 'invalid',
      'Substrate concentration is not substrate consumed. Yield stays missing.'
    ));
  }
  items.push(item(
    dimension,
    'cohort',
    'batch_variability',
    null,
    'missing',
    'An explicit within-lot cohort object is required before dispersion is calculated. Endpoints are not grouped automatically.'
  ));
  return items;
}

function bioreactorItems(view) {
  const dimension = 'bioreactor_engineering_compatibility';
  const items = [];
  for (const vessel of [view.pilot, view.manufacturing]) {
    const mechanics = evaluateVesselMechanics(vessel);
    items.push(item(
      dimension,
      'specific_power_input',
      'specific_power_input',
      vessel.id,
      mechanics.specificPower.status === 'calculated' ? 'present_usable' : 'missing',
      'Direct P/V is a descriptor. It does not prove mixing equivalence.'
    ));
    items.push(item(
      dimension,
      'impeller_tip_speed',
      'impeller_tip_speed',
      vessel.id,
      mechanics.tipSpeed.status === 'calculated' ? 'present_usable' : 'missing',
      'Tip speed is a kinematic descriptor.'
    ));
    for (const field of ['power_number', 'fluid_density']) {
      const found = measurement(vessel, field);
      items.push(item(
        dimension,
        field,
        'specific_power_input',
        evidenceIdOf(found),
        finiteMeasurement(vessel, field) ? 'present_usable' : 'missing',
        'The ungassed power-number correlation is missing this input. Nominal volume is not a substitute.'
      ));
    }
  }
  if (!view.slice) {
    for (const field of [
      'volumetric_mass_transfer_coefficient',
      'declared_oxygen_transfer_rate',
      'oxygen_transfer_rate',
      'declared_oxygen_uptake_rate',
      'oxygen_uptake_rate',
      'dissolved_oxygen_balance',
      'cooling_duty',
      'overall_heat_transfer_coefficient',
      'process_demand'
    ]) {
      items.push(item(
        dimension,
        field,
        field === 'declared_oxygen_transfer_rate' || field === 'declared_oxygen_uptake_rate' ? null : field,
        null,
        'not_applicable',
        'This scenario does not select a manufacturing evidence slice. Certificate spread is not a transfer, uptake, or cooling result.'
      ));
    }
    return items;
  }
  const oxygenRecord = view.slice;
  const oxygen = evaluateOxygenEvidence(oxygenRecord.measurements, oxygenRecord.id);
  const kla = measurement(oxygenRecord, 'volumetric_mass_transfer_coefficient');
  const reportedOtr = measurement(oxygenRecord, 'oxygen_transfer_rate');
  const reportedOur = measurement(oxygenRecord, 'oxygen_uptake_rate');
  const klaPresent = finiteMeasurement(oxygenRecord, 'volumetric_mass_transfer_coefficient');
  const otrPresent = finiteMeasurement(oxygenRecord, 'oxygen_transfer_rate');
  const ourPresent = finiteMeasurement(oxygenRecord, 'oxygen_uptake_rate');
  items.push(item(
    dimension,
    'volumetric_mass_transfer_coefficient',
    'volumetric_mass_transfer_coefficient',
    evidenceIdOf(kla),
    klaPresent ? 'present_usable' : 'missing',
    klaPresent
      ? 'Declared kLa evidence is present. The kLa formula itself is not adopted.'
      : 'Target kLa is null. Null is not zero transfer.'
  ));
  items.push(item(
    dimension,
    'declared_oxygen_transfer_rate',
    null,
    evidenceIdOf(reportedOtr),
    otrPresent ? 'present_usable' : 'missing',
    otrPresent
      ? 'Declared OTR evidence slot is visible and is not a calculated result.'
      : 'Declared OTR is null. Null is not zero transfer.'
  ));
  items.push(item(
    dimension,
    'oxygen_transfer_rate',
    'oxygen_transfer_rate',
    evidenceIdOf(reportedOtr),
    oxygen.oxygenTransferRate.value === null ? 'missing' : 'present_usable',
    'Calculated OTR needs kLa, saturation, and dissolved oxygen on one basis. A declared OTR slot is not copied into the result.'
  ));
  items.push(item(
    dimension,
    'declared_oxygen_uptake_rate',
    null,
    evidenceIdOf(reportedOur),
    ourPresent ? 'present_usable' : 'missing',
    ourPresent
      ? 'Declared OUR evidence slot is visible and is not the qO2 times biomass result.'
      : 'Declared OUR is null. Null is not zero uptake.'
  ));
  items.push(item(
    dimension,
    'oxygen_uptake_rate',
    'oxygen_uptake_rate',
    evidenceIdOf(reportedOur),
    oxygen.oxygenUptakeRate.value === null ? 'missing' : 'present_usable',
    'Calculated OUR needs specific uptake and biomass on one basis. An off-gas stand-in is not that product.'
  ));
  items.push(item(
    dimension,
    'dissolved_oxygen_balance',
    'dissolved_oxygen_balance',
    oxygenRecord.id,
    oxygen.dissolvedOxygenBalance.value === null ? 'missing' : 'present_usable',
    'The dissolved-oxygen derivative needs compatible OTR and OUR plus the constant-volume assumptions.'
  ));
  const thermalRecord = view.slice;
  const thermal = evaluateThermalEvidence(thermalRecord, thermalRecord.id);
  const cooling = measurement(thermalRecord, 'cooling_duty');
  items.push(item(
    dimension,
    'cooling_duty',
    'heat_removal_comparison',
    evidenceIdOf(cooling),
    cooling && cooling.quantity && cooling.quantity.valueKind === 'absent' ? 'missing' : (finiteMeasurement(thermalRecord, 'cooling_duty') ? 'present_usable' : 'missing'),
    cooling && cooling.quantity && cooling.quantity.value === null
      ? 'Cooling duty is null. Capacity is not inferred from vessel volume.'
      : 'Declared cooling duty is documented capacity evidence. It is not the U*A*delta_T_lm result.'
  ));
  items.push(item(
    dimension,
    'overall_heat_transfer_coefficient',
    'heat_removal_comparison',
    thermalRecord.id,
    thermal.modelDuty.value === null ? 'missing' : 'present_usable',
    'U, area, and a valid temperature difference are absent, so model heat duty is not calculated.'
  ));
  items.push(item(
    dimension,
    'process_demand',
    'heat_removal_comparison',
    thermalRecord.id,
    thermal.thermalDifference.value === null ? 'missing' : 'present_usable',
    'Process heat demand is absent, so the thermal difference is not a margin.'
  ));
  return items;
}

function feedstockItems(view) {
  const dimension = 'feedstock_and_material_robustness';
  const items = [];
  const observations = [];
  for (const lot of view.lots) {
    const assay = (lot.assays || []).find((entry) => entry.quantityKind === 'substrate_mass_fraction');
    const usable = Boolean(assay && typeof assay.quantity.value === 'number' && Number.isFinite(assay.quantity.value));
    items.push(item(
      dimension,
      'substrate_mass_fraction',
      null,
      evidenceIdOf(assay),
      usable ? 'present_usable' : 'missing',
      usable ? `Certificate observation for ${lot.id}.` : `Certificate assay missing for ${lot.id}.`
    ));
    if (usable) {
      observations.push({
        lotId: lot.id,
        value: assay.quantity.value,
        unit: assay.quantity.unit,
        basis: assay.quantity.basis,
        evidenceId: evidenceIdOf(assay)
      });
    }
  }
  let spread = null;
  if (observations.length >= 2) {
    const deltas = [];
    for (let index = 1; index < observations.length; index += 1) {
      deltas.push(compareQuantities({
        value: observations[0].value,
        unit: observations[0].unit,
        basis: observations[0].basis,
        quantityKind: 'substrate_mass_fraction'
      }, {
        value: observations[index].value,
        unit: observations[index].unit,
        basis: observations[index].basis,
        quantityKind: 'substrate_mass_fraction'
      }));
    }
    spread = {
      observations,
      comparisons: deltas,
      causalLinkToPilotOutcomes: null,
      processFailure: null
    };
  }
  return { items, spread };
}

function downstreamItems(view) {
  const dimension = 'downstream_compatibility';
  const profile = view.downstream;
  const items = (profile.stages || []).map((stage) => item(
    dimension,
    'downstream_stage',
    null,
    stage.id,
    stage.name ? 'present_usable' : 'missing',
    'Stage name is a profile entry. It does not size equipment.'
  ));
  const capacity = profile.capacityMeasurement;
  const absent = Boolean(capacity && capacity.quantity && capacity.quantity.value === null);
  items.push(item(
    dimension,
    'downstream_processing_capacity',
    null,
    evidenceIdOf(capacity),
    absent ? 'missing' : 'present_usable',
    'Downstream capacity is null. No flow or equipment size is inferred from the stage list.'
  ));
  return items;
}

function industrialItems() {
  const dimension = 'industrial_and_economic_feasibility';
  return ['utility_demand', 'cycle_time', 'throughput', 'cost_or_tea'].map((field) => item(
    dimension,
    field,
    null,
    null,
    'missing',
    'No utility, cycle-time, throughput, or cost evidence is in the packet. No TEA threshold is fabricated.'
  ));
}

function packetView(documents, scenarioId) {
  const vessels = documents['vessel-profiles.json'].vessels;
  const basis = documents['design-basis.json'];
  const manufacturing = documents['manufacturing-target.json'];
  return {
    scenarioId,
    pilot: vessels.find((entry) => entry.id === basis.sourceVesselId),
    manufacturing: vessels.find((entry) => entry.id === basis.targetVesselId),
    runs: documents['pilot-runs.json'].runs,
    slice: manufacturing.scenarios.find((entry) => entry.scenarioId === scenarioId) || null,
    lots: documents['feedstock-lots.json'].lots,
    downstream: documents['downstream-profile.json'],
    basis
  };
}

/**
 * Coverage, compatibility, and review disposition for one scenario packet.
 * Scenario D does not turn lot-certificate spread into a pilot-outcome cause.
 */
export function evaluateScenarioQuality(documents, scenarioId) {
  const view = packetView(documents, scenarioId);
  const feedstock = feedstockItems(view);
  const dimensions = [
    rollup('biological_and_process_robustness', biologicalItems(view)),
    rollup('bioreactor_engineering_compatibility', bioreactorItems(view)),
    rollup('feedstock_and_material_robustness', feedstock.items),
    rollup('downstream_compatibility', downstreamItems(view)),
    rollup('industrial_and_economic_feasibility', industrialItems())
  ];
  const criteria = view.basis.criteria.map((criterion) => ({
    criterionId: criterion.id,
    ...assessEngineeringCompatibility(criterion, null)
  }));
  return {
    schemaVersion: '2.0.0',
    dataClass: 'synthetic_demo',
    scenarioId,
    evidenceCoverage: dimensions,
    engineeringCompatibility: {
      axis: 'engineering_compatibility',
      status: criteria.every((entry) => entry.status === 'undetermined') ? 'undetermined' : 'mixed',
      criteria
    },
    humanReviewDisposition: HUMAN_REVIEW_DISPOSITION,
    uncertainty: governUncertainty(view.basis),
    feedstockSpread: feedstock.spread,
    limitations: [
      'Coverage counts are exact applicable denominators. They are not a weighted score.',
      'Human review remains pending_human_review.',
      'Certificate spread has no causal link to pilot outcomes.'
    ]
  };
}
