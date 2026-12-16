// Evidence quality for the five ScaleGate dimensions.
// Coverage, engineering compatibility, and human review stay independent.
// Unknown uncertainty stays null. No confidence percentage or traffic-light score is created.
// This module does not orchestrate a packet DAG and does not approve a review.

import { compareQuantities } from './compare.js';
import { evaluateVesselMechanics } from './mechanical.js';
import { ambiguityLimitation, resolveMeasurementList } from './measurementSelection.js';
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

function describeMeasurement(record, kind, selections) {
  const resolved = resolveMeasurementList(record && record.measurements, kind, record && record.id, selections);
  const found = resolved.ambiguous ? null : resolved.measurement;
  const finite = Boolean(found && found.quantity && typeof found.quantity.value === 'number' && Number.isFinite(found.quantity.value));
  return {
    ...resolved,
    found,
    finite,
    evidenceId: resolved.ambiguous ? null : evidenceIdOf(found)
  };
}

function statusCoverage(result) {
  if (!result) {
    return 'missing';
  }
  if (result.status === 'calculated' || result.status === 'calculated_with_assumptions') {
    return 'present_usable';
  }
  if (result.status === 'invalid_inputs') {
    return 'invalid';
  }
  if (result.status === 'incompatible_basis') {
    return 'incompatible';
  }
  if (result.status === 'not_applicable') {
    return 'not_applicable';
  }
  return 'missing';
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
    const activity = describeMeasurement(run, 'enzyme_activity', view.selections);
    items.push(item(
      dimension,
      'enzyme_activity',
      null,
      activity.evidenceId,
      activity.ambiguous ? 'invalid' : (activity.found && activity.found.quantity && activity.found.quantity.value !== null && activity.found.quantity.unit === 'U/mL' ? 'present_usable' : 'missing'),
      activity.ambiguous
        ? ambiguityLimitation('enzyme_activity', activity.candidateIds)
        : (activity.found ? 'Endpoint enzyme activity is an observation in U/mL.' : 'Endpoint enzyme activity is absent.')
    ));
    const performance = activity.ambiguous ? null : evaluateRunPerformance(run);
    items.push(item(
      dimension,
      'delta_t',
      'volumetric_productivity',
      run.id,
      performance ? statusCoverage(performance.volumetricProductivity) : 'invalid',
      'Elapsed interval is null. A productivity rate is not inferred from the endpoint.'
    ));
    items.push(item(
      dimension,
      'substrate_consumed',
      'fermentation_yield',
      run.id,
      performance ? (performance.fermentationYield.status === 'missing_inputs' ? 'missing' : statusCoverage(performance.fermentationYield)) : 'invalid',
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
    const powerAmbiguous = ['impeller_power', 'working_volume']
      .map((kind) => describeMeasurement(vessel, kind, view.selections))
      .filter((entry) => entry.ambiguous);
    const tipAmbiguous = ['rotational_speed', 'impeller_diameter']
      .map((kind) => describeMeasurement(vessel, kind, view.selections))
      .filter((entry) => entry.ambiguous);
    items.push(item(
      dimension,
      'specific_power_input',
      'specific_power_input',
      vessel.id,
      powerAmbiguous.length > 0 ? 'invalid' : statusCoverage(mechanics.specificPower),
      powerAmbiguous.length > 0
        ? powerAmbiguous.map((entry) => ambiguityLimitation(entry.kind, entry.candidateIds)).join(' ')
        : 'Direct P/V is a descriptor. It does not prove mixing equivalence.'
    ));
    items.push(item(
      dimension,
      'impeller_tip_speed',
      'impeller_tip_speed',
      vessel.id,
      tipAmbiguous.length > 0 ? 'invalid' : statusCoverage(mechanics.tipSpeed),
      tipAmbiguous.length > 0
        ? tipAmbiguous.map((entry) => ambiguityLimitation(entry.kind, entry.candidateIds)).join(' ')
        : 'Tip speed is a kinematic descriptor.'
    ));
    for (const field of ['power_number', 'fluid_density']) {
      const found = describeMeasurement(vessel, field, view.selections);
      items.push(item(
        dimension,
        field,
        'specific_power_input',
        found.evidenceId,
        found.ambiguous ? 'invalid' : (found.finite ? 'present_usable' : 'missing'),
        found.ambiguous
          ? ambiguityLimitation(field, found.candidateIds)
          : 'The ungassed power-number correlation is missing this input. Nominal volume is not a substitute.'
      ));
    }
  }
  // A missing slice is an empty target context. It is not scenario D, and it does not read the vessel's own oxygen rows.
  const oxygenRecord = view.slice || {
    id: view.manufacturing && view.manufacturing.id ? view.manufacturing.id : 'unscoped',
    measurements: []
  };
  const oxygen = evaluateOxygenEvidence(oxygenRecord.measurements, oxygenRecord.id, view.selections);
  const kla = describeMeasurement(oxygenRecord, 'volumetric_mass_transfer_coefficient', view.selections);
  const reportedOtr = describeMeasurement(oxygenRecord, 'oxygen_transfer_rate', view.selections);
  const reportedOur = describeMeasurement(oxygenRecord, 'oxygen_uptake_rate', view.selections);
  items.push(item(
    dimension,
    'volumetric_mass_transfer_coefficient',
    'volumetric_mass_transfer_coefficient',
    kla.evidenceId,
    kla.ambiguous ? 'invalid' : (kla.finite ? 'present_usable' : 'missing'),
    kla.ambiguous
      ? ambiguityLimitation('volumetric_mass_transfer_coefficient', kla.candidateIds)
      : (kla.finite
        ? 'Declared kLa evidence is present. The kLa formula itself is not adopted.'
        : 'Target kLa is null. Null is not zero transfer.')
  ));
  items.push(item(
    dimension,
    'declared_oxygen_transfer_rate',
    null,
    reportedOtr.evidenceId,
    reportedOtr.ambiguous ? 'invalid' : (reportedOtr.finite ? 'present_usable' : 'missing'),
    reportedOtr.ambiguous
      ? ambiguityLimitation('oxygen_transfer_rate', reportedOtr.candidateIds)
      : (reportedOtr.finite
        ? 'Declared OTR evidence slot is visible and is not a calculated result.'
        : 'Declared OTR is null. Null is not zero transfer.')
  ));
  items.push(item(
    dimension,
    'oxygen_transfer_rate',
    'oxygen_transfer_rate',
    reportedOtr.evidenceId,
    statusCoverage(oxygen.oxygenTransferRate),
    'Calculated OTR needs kLa, saturation, and dissolved oxygen on one basis. A declared OTR slot is not copied into the result.'
  ));
  items.push(item(
    dimension,
    'declared_oxygen_uptake_rate',
    null,
    reportedOur.evidenceId,
    reportedOur.ambiguous ? 'invalid' : (reportedOur.finite ? 'present_usable' : 'missing'),
    reportedOur.ambiguous
      ? ambiguityLimitation('oxygen_uptake_rate', reportedOur.candidateIds)
      : (reportedOur.finite
        ? 'Declared OUR evidence slot is visible and is not the qO2 times biomass result.'
        : 'Declared OUR is null. Null is not zero uptake.')
  ));
  items.push(item(
    dimension,
    'oxygen_uptake_rate',
    'oxygen_uptake_rate',
    reportedOur.evidenceId,
    statusCoverage(oxygen.oxygenUptakeRate),
    'Calculated OUR needs specific uptake and biomass on one basis. An off-gas stand-in is not that product.'
  ));
  items.push(item(
    dimension,
    'dissolved_oxygen_balance',
    'dissolved_oxygen_balance',
    oxygenRecord.id,
    statusCoverage(oxygen.dissolvedOxygenBalance),
    'The dissolved-oxygen derivative needs compatible OTR and OUR plus the constant-volume assumptions.'
  ));
  const thermal = evaluateThermalEvidence(oxygenRecord, oxygenRecord.id, view.selections);
  const cooling = describeMeasurement(oxygenRecord, 'cooling_duty', view.selections);
  const coolingAbsent = Boolean(cooling.found && cooling.found.quantity && cooling.found.quantity.value === null);
  items.push(item(
    dimension,
    'cooling_duty',
    'heat_removal_comparison',
    cooling.evidenceId,
    cooling.ambiguous ? 'invalid' : (coolingAbsent || !cooling.finite ? 'missing' : 'present_usable'),
    cooling.ambiguous
      ? ambiguityLimitation('cooling_duty', cooling.candidateIds)
      : (coolingAbsent || !cooling.finite
        ? 'Cooling duty is null. Capacity is not inferred from vessel volume.'
        : 'Declared cooling duty is documented capacity evidence. It is not the U*A*delta_T_lm result, and vessel_duty is not rated_duty.')
  ));
  items.push(item(
    dimension,
    'overall_heat_transfer_coefficient',
    'heat_removal_comparison',
    oxygenRecord.id,
    statusCoverage(thermal.modelDuty),
    'U, area, and a valid temperature difference are absent, so model heat duty is not calculated.'
  ));
  items.push(item(
    dimension,
    'process_demand',
    'heat_removal_comparison',
    oxygenRecord.id,
    statusCoverage(thermal.thermalDifference),
    'Process heat demand is absent, so the thermal difference is not a margin.'
  ));
  return items;
}

function feedstockItems(view) {
  const dimension = 'feedstock_and_material_robustness';
  const items = [];
  const observations = [];
  for (const lot of view.lots) {
    const assays = (lot.assays || []).filter((entry) => entry && entry.quantityKind === 'substrate_mass_fraction');
    if (assays.length > 1) {
      items.push(item(
        dimension,
        'substrate_mass_fraction',
        null,
        null,
        'invalid',
        ambiguityLimitation('substrate_mass_fraction', assays.map((entry) => entry.id).filter((id) => typeof id === 'string'))
      ));
      continue;
    }
    const assay = assays[0] || null;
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

function packetView(documents, scenarioId, selections) {
  const vessels = documents['vessel-profiles.json'].vessels;
  const basis = documents['design-basis.json'];
  const manufacturing = documents['manufacturing-target.json'];
  const slice = typeof scenarioId === 'string'
    ? manufacturing.scenarios.find((entry) => entry.scenarioId === scenarioId) || null
    : null;
  return {
    scenarioId: scenarioId ?? null,
    pilot: vessels.find((entry) => entry.id === basis.sourceVesselId),
    manufacturing: vessels.find((entry) => entry.id === basis.targetVesselId),
    runs: documents['pilot-runs.json'].runs,
    slice,
    lots: documents['feedstock-lots.json'].lots,
    downstream: documents['downstream-profile.json'],
    basis,
    selections: selections && typeof selections === 'object' ? selections : {}
  };
}

/**
 * Coverage, compatibility, and review disposition for one scenario packet.
 * Scenario D does not turn lot-certificate spread into a pilot-outcome cause.
 */
export function evaluateScenarioQuality(documents, scenarioId, selections = {}) {
  const view = packetView(documents, scenarioId ?? null, selections);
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
