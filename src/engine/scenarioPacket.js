// Scenario selections for the synthetic packet.
// This file does not read sample-data and does not calculate results.

export const SCENARIO_IDS = ['A', 'B', 'C', 'D'];

export function packetFromDocuments(documents) {
  return {
    campaign: documents['campaign.json'],
    hostProduct: documents['host-product.json'],
    vessels: documents['vessel-profiles.json'].vessels,
    runs: [
      ...documents['laboratory-runs.json'].runs,
      ...documents['pilot-runs.json'].runs
    ],
    lots: documents['feedstock-lots.json'].lots,
    downstream: documents['downstream-profile.json'],
    designBasis: documents['design-basis.json'],
    manufacturingTarget: documents['manufacturing-target.json']
  };
}

/** Explicit selection. Scenario D does not choose a manufacturing slice or a cohort. */
export function selectionForScenario(scenarioId) {
  return {
    campaignId: 'PF-PROT-001',
    sourceVesselId: 'VES-PILOT-500L',
    targetVesselId: 'VES-MFG-10000L',
    runIds: ['RUN-PILOT-001', 'RUN-PILOT-002', 'RUN-PILOT-003'],
    cohortRunIds: null,
    manufacturingSliceId: scenarioId === 'D' ? null : scenarioId,
    evaluationSelections: {}
  };
}
