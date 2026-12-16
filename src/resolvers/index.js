import Resolver from '@forge/resolver';
import { createRequire } from 'node:module';

import { evaluatePacket } from '../engine/evaluatePacket.js';
import { packetFromDocuments, SCENARIO_IDS, selectionForScenario } from '../engine/scenarioPacket.js';

const require = createRequire(import.meta.url);

// Scenario inputs are the synthetic records. The oracle file is not loaded.
const documents = {
  'campaign.json': require('../../sample-data/campaign.json'),
  'host-product.json': require('../../sample-data/host-product.json'),
  'vessel-profiles.json': require('../../sample-data/vessel-profiles.json'),
  'laboratory-runs.json': require('../../sample-data/laboratory-runs.json'),
  'pilot-runs.json': require('../../sample-data/pilot-runs.json'),
  'feedstock-lots.json': require('../../sample-data/feedstock-lots.json'),
  'downstream-profile.json': require('../../sample-data/downstream-profile.json'),
  'design-basis.json': require('../../sample-data/design-basis.json'),
  'manufacturing-target.json': require('../../sample-data/manufacturing-target.json')
};

const resolver = new Resolver();

resolver.define('getText', (req) => {
  console.log(req);
  return 'Hello, world!';
});

resolver.define('evaluateScaleGatePacket', (req) => {
  const payload = req && req.payload && typeof req.payload === 'object' ? req.payload : {};
  if (typeof payload.scenarioId === 'string') {
    if (!SCENARIO_IDS.includes(payload.scenarioId)) {
      return evaluatePacket({ packet: {}, selection: {}, asOf: null });
    }
    return evaluatePacket({
      packet: packetFromDocuments(documents),
      selection: selectionForScenario(payload.scenarioId),
      asOf: null
    });
  }
  return evaluatePacket({
    packet: payload.packet,
    selection: payload.selection,
    asOf: Object.prototype.hasOwnProperty.call(payload, 'asOf') ? payload.asOf : null
  });
});

export const handler = resolver.getDefinitions();
