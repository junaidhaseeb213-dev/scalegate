'use strict';

// Evidence-completeness rules for Scenarios A-D.
// This module does not compute P/V, tip speed, OTR, yield, or any other
// scale-up result. It only checks whether required evidence slots are
// populated, null, or variable, then assigns the S1 readiness label.

const { CALCULATIONS, READINESS, VESSELS, PILOT_RUNS, LOTS } = require('./constants');
const { measurementByKind } = require('./loadDataset');

const CALCULATION_IDS = CALCULATIONS.map((item) => item.id);

function finite(quantity) {
  return typeof quantity.value === 'number' && Number.isFinite(quantity.value);
}

function absent(quantity) {
  return (
    quantity.value === null &&
    quantity.valueKind === 'absent' &&
    quantity.qualityStatus === 'absent_not_zero'
  );
}

function slice(manufacturingTarget, scenarioId) {
  const found = manufacturingTarget.scenarios.find((item) => item.scenarioId === scenarioId);
  if (!found) {
    throw new Error(`Missing manufacturing scenario ${scenarioId}`);
  }
  return found;
}

function baseFinding(scenarioId, scopeDimensionIds, expectedReadiness, expectedEvidenceGaps) {
  return {
    scenarioId,
    scopeDimensionIds,
    expectedReadiness,
    expectedEvidenceGaps,
    expectedCalculationExecution: 'not_calculated',
    calculationIds: CALCULATION_IDS,
    authority: 'none'
  };
}

// Scenario A reviews mixing, oxygen, heat, and activity evidence.
// Dimension 5 is outside this scope and is judged only by Scenario D.
function evaluateScenarioA(vessels, pilotRuns, manufacturingTarget) {
  const pilot = vessels.find((item) => item.id === VESSELS.pilot.id);
  const mfg = vessels.find((item) => item.id === VESSELS.mfg.id);
  const target = slice(manufacturingTarget, 'A');
  const vesselKinds = [
    'total_volume',
    'working_volume',
    'nominal_volume',
    'impeller_diameter',
    'rotational_speed',
    'rotational_speed_rpm',
    'impeller_power'
  ];
  for (const kind of vesselKinds) {
    if (!finite(measurementByKind(pilot.measurements, kind).quantity)) {
      throw new Error(`Scenario A pilot vessel is missing finite ${kind}`);
    }
    if (!finite(measurementByKind(mfg.measurements, kind).quantity)) {
      throw new Error(`Scenario A manufacturing vessel is missing finite ${kind}`);
    }
  }
  for (const kind of ['power_number', 'fluid_density']) {
    if (!absent(measurementByKind(pilot.measurements, kind).quantity)) {
      throw new Error(`Scenario A expected absent ${kind} on the pilot vessel`);
    }
  }
  for (const kind of [
    'volumetric_mass_transfer_coefficient',
    'oxygen_transfer_rate',
    'cooling_duty'
  ]) {
    if (!finite(measurementByKind(pilot.measurements, kind).quantity)) {
      throw new Error(`Scenario A pilot vessel is missing finite ${kind}`);
    }
    if (!finite(measurementByKind(target.measurements, kind).quantity)) {
      throw new Error(`Scenario A target slice is missing finite ${kind}`);
    }
  }
  if (!finite(measurementByKind(target.measurements, 'oxygen_uptake_rate').quantity)) {
    throw new Error('Scenario A target slice is missing finite oxygen_uptake_rate');
  }
  if (pilotRuns.length !== PILOT_RUNS.length) {
    throw new Error('Scenario A requires the three comparable pilot runs');
  }
  for (const run of pilotRuns) {
    for (const kind of ['enzyme_activity', 'oxygen_uptake_rate', 'substrate_mass_concentration']) {
      if (!finite(measurementByKind(run.measurements, kind).quantity)) {
        throw new Error(`Scenario A run ${run.id} is missing finite ${kind}`);
      }
    }
    const activity = measurementByKind(run.measurements, 'enzyme_activity');
    if (activity.quantity.unit !== 'U/mL') {
      throw new Error(`Scenario A activity unit on ${run.id} is not U/mL`);
    }
  }
  return baseFinding(
    'A',
    ['DIM-MIXING', 'DIM-OXYGEN', 'DIM-HEAT', 'DIM-ACTIVITY'],
    READINESS.READY_FOR_ENGINEERING_REVIEW,
    []
  );
}

// Scenario B keeps the rest of the target slice and removes kLa and OTR.
function evaluateScenarioB(manufacturingTarget) {
  const target = slice(manufacturingTarget, 'B');
  const kla = measurementByKind(target.measurements, 'volumetric_mass_transfer_coefficient').quantity;
  const otr = measurementByKind(target.measurements, 'oxygen_transfer_rate').quantity;
  const our = measurementByKind(target.measurements, 'oxygen_uptake_rate').quantity;
  const cooling = measurementByKind(target.measurements, 'cooling_duty').quantity;
  if (!absent(kla) || !absent(otr) || !finite(our) || !finite(cooling)) {
    throw new Error('Scenario B evidence shape does not match the missing kLa/OTR case');
  }
  return baseFinding('B', ['DIM-OXYGEN'], READINESS.INSUFFICIENT_EVIDENCE, [
    'volumetric_mass_transfer_coefficient',
    'oxygen_transfer_rate'
  ]);
}

// Scenario C removes only the target cooling-duty slot.
function evaluateScenarioC(manufacturingTarget) {
  const target = slice(manufacturingTarget, 'C');
  const kla = measurementByKind(target.measurements, 'volumetric_mass_transfer_coefficient').quantity;
  const otr = measurementByKind(target.measurements, 'oxygen_transfer_rate').quantity;
  const our = measurementByKind(target.measurements, 'oxygen_uptake_rate').quantity;
  const cooling = measurementByKind(target.measurements, 'cooling_duty').quantity;
  if (!finite(kla) || !finite(otr) || !finite(our) || !absent(cooling)) {
    throw new Error('Scenario C evidence shape does not match the missing cooling-duty case');
  }
  return baseFinding('C', ['DIM-HEAT'], READINESS.INSUFFICIENT_EVIDENCE, ['cooling_duty']);
}

// Scenario D has certificate values that differ, and a null downstream capacity.
// Lot evidence is present, so the scope is conditional rather than empty.
function evaluateScenarioD(feedstock, downstream) {
  if (feedstock.lots.length !== LOTS.length) {
    throw new Error('Scenario D requires three feedstock lots');
  }
  const assays = feedstock.lots.map(
    (lot) => measurementByKind(lot.assays, 'substrate_mass_fraction').quantity.value
  );
  if (!assays.every((value) => typeof value === 'number' && Number.isFinite(value))) {
    throw new Error('Scenario D feedstock assays must be finite');
  }
  if (new Set(assays).size < 2) {
    throw new Error('Scenario D requires lot-to-lot assay differences');
  }
  const capacity = measurementByKind(
    [downstream.capacityMeasurement],
    'downstream_processing_capacity'
  ).quantity;
  if (!absent(capacity)) {
    throw new Error('Scenario D downstream capacity must be an explicit null');
  }
  return baseFinding('D', ['DIM-MATERIALS'], READINESS.CONDITIONAL, [
    'downstream_processing_capacity'
  ]);
}

function evaluateScenarios(documents) {
  const vessels = documents['vessel-profiles.json'].vessels;
  const pilotRuns = documents['pilot-runs.json'].runs;
  const manufacturingTarget = documents['manufacturing-target.json'];
  const feedstock = documents['feedstock-lots.json'];
  const downstream = documents['downstream-profile.json'];
  return [
    evaluateScenarioA(vessels, pilotRuns, manufacturingTarget),
    evaluateScenarioB(manufacturingTarget),
    evaluateScenarioC(manufacturingTarget),
    evaluateScenarioD(feedstock, downstream)
  ];
}

function projectFinding(finding) {
  return {
    scenarioId: finding.scenarioId,
    scopeDimensionIds: finding.scopeDimensionIds,
    expectedReadiness: finding.expectedReadiness,
    expectedEvidenceGaps: finding.expectedEvidenceGaps,
    expectedCalculationExecution: finding.expectedCalculationExecution,
    calculationIds: finding.calculationIds,
    authority: finding.authority
  };
}

module.exports = {
  evaluateScenarios,
  projectFinding
};
