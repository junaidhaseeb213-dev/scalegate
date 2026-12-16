// Shared measurement selection.
// A quantity kind with more than one row is ambiguous until evaluationSelections names one id.
// The first row is not a selection, and the larger value is not preferred.

export function explicitMeasurementId(selections, contextId, kind) {
  if (!selections || typeof selections !== 'object') {
    return null;
  }
  const contextualKey = `${contextId}:${kind}`;
  const contextual = selections[contextualKey];
  if (typeof contextual === 'string' && contextual.length > 0) {
    return contextual;
  }
  const plain = selections[kind];
  return typeof plain === 'string' && plain.length > 0 ? plain : null;
}

/**
 * Resolve one quantity kind inside one context.
 * Zero rows means the input is absent. One row is that measurement.
 * Several rows require an explicit measurement id that matches exactly one candidate.
 */
export function resolveMeasurementList(measurements, kind, contextId, selections) {
  const rows = (measurements || []).filter((item) => item && item.quantityKind === kind);
  const candidateIds = rows.map((item) => item.id).filter((id) => typeof id === 'string');
  if (rows.length === 0) {
    return { measurement: null, ambiguous: false, candidateIds: [] };
  }
  if (rows.length === 1) {
    return { measurement: rows[0], ambiguous: false, candidateIds };
  }
  const chosenId = explicitMeasurementId(selections, contextId, kind);
  const chosen = rows.filter((item) => item.id === chosenId);
  if (chosen.length === 1) {
    return { measurement: chosen[0], ambiguous: false, candidateIds: [chosen[0].id] };
  }
  return { measurement: null, ambiguous: true, candidateIds };
}

export function ambiguityCodes(candidateIds) {
  return ['AMBIGUOUS_SELECTION', ...candidateIds.map((id) => `AMBIGUOUS_CANDIDATE:${id}`)];
}

export function ambiguityLimitation(kind, candidateIds) {
  return `AMBIGUOUS_SELECTION for ${kind}. Candidate measurement ids: ${candidateIds.join(', ')}. No id was named in evaluationSelections, so none of these measurements was used.`;
}
