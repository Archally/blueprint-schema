/**
 * @typedef {{
 *   status: 'stated', actor: string, source: 'actor' | 'operation.initiated_by', candidates: string[]
 * } | {
 *   status: 'inferred', actor: string, source: 'primary_actor' | 'operation.initiated_by', candidates: string[]
 * } | {
 *   status: 'system', source: 'operation.kind'
 * } | {
 *   status: 'gap', reason: string
 * }} ScenarioParticipantSelection
 */

/**
 * An authored actor or sole initiator establishes the performer. With multiple initiators the
 * eligible primary actor takes precedence, then the first listed initiator.
 *
 * @param {'actor' | 'operation' | 'event' | 'none'} performedBy
 * @param {readonly string[]} performers
 * @param {string} [primaryActor]
 * @param {string} [gapReason]
 * @returns {ScenarioParticipantSelection}
 */
export function selectScenarioParticipant(
  performedBy,
  performers,
  primaryActor,
  gapReason = 'it names neither an operation nor an actor',
) {
  if (performedBy === 'event') {
    return { status: 'system', source: 'operation.kind' };
  }
  const candidates = [...new Set(performers)];
  const first = candidates[0];
  if (performedBy === 'none' || first === undefined) {
    return { status: 'gap', reason: gapReason };
  }
  if (performedBy === 'actor') {
    return { status: 'stated', actor: first, source: 'actor', candidates };
  }
  if (candidates.length === 1) {
    return { status: 'stated', actor: first, source: 'operation.initiated_by', candidates };
  }
  if (primaryActor !== undefined && candidates.includes(primaryActor)) {
    return { status: 'inferred', actor: primaryActor, source: 'primary_actor', candidates };
  }
  return { status: 'inferred', actor: first, source: 'operation.initiated_by', candidates };
}
