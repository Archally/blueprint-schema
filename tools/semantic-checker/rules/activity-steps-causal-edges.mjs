/**
 * The seam between an activity's `steps` and the domain's causal links.
 *
 * `steps` states the ORDER operations run in inside one activity of one story; `produces`,
 * `reacts_to` and `translates` state CAUSALITY, true of an operation wherever it appears.
 *
 * `translates` is read as a reaction. An integration event that `translates` a domain event is
 * published by a handler that hears the domain event, so it stands where an operation that
 * `reacts_to` the domain event stands: after it, and after the operation that produces it. The two are written
 * independently and agree where they overlap, so two adjacent steps can stand in three relations
 * to the causal graph:
 *
 *   forward  - the first produces the second, or produces an event the second reacts to, or the
 *              second reacts to the first: the order restates a declared edge;
 *   reverse  - the SECOND produces the FIRST (directly or through an event the first reacts to),
 *              or the first reacts to the second: the order contradicts a declared edge, and the
 *              two statements cannot both be true;
 *   none     - no declared edge joins them: a person acted next, or a read ran, and the causal
 *              graph has nothing to say about that by design.
 *
 * Two distinct targets one operation `produces` with mode `one_of` or `any` (the schema's default when no
 * mode is stated) are alternative outcomes of that operation. Written next to each other in
 * `steps`, they list what may happen, not a sequence the domain should join, so a pair of them no
 * edge joins is not eligible: it is left out of both the count and the number of pairs it is
 * counted against. A pair of them that a declared edge does join is classified as any other pair.
 *
 * Two rules read this once. `activityStepsReverseCausalEdge` reports the reverse pairs; a pair
 * that is both forward and reverse (a cycle the model declares) is not a contradiction of the
 * order and is left alone. `activityStepsWithoutCausalEdge` counts the pairs no edge joins, so a
 * reader can see how much of a story's sequence the causal graph carries and how much only the
 * steps do.
 *
 * A step's reference is resolved through the story's own `operationsDetail`, which the model
 * builder writes from the same list and relation building resolves against the real entities. A
 * step naming an operation nothing declares is skipped here: that is a cross-reference finding,
 * not a statement about order.
 */

/** Production modes whose targets are alternatives; `any` is the schema's default. */
const ALTERNATIVE_MODES = new Set(['one_of', 'any']);

/** @param {unknown} value @returns {Record<string, unknown>} */
function recordOf(value) {
  return value && typeof value === 'object' ? /** @type {Record<string, unknown>} */ (value) : {};
}

/** @param {unknown} value @returns {Array<Record<string, unknown>>} */
function recordsOf(value) {
  return Array.isArray(value) ? value.filter((item) => item && typeof item === 'object') : [];
}

/**
 * Each activity's step references resolved to entity ids, in order. An activity with fewer than
 * two resolved steps contributes no pair.
 *
 * @param {unknown} subject
 * @returns {Array<{ activityId: string; steps: Array<{ ref: string; id: string } | undefined> }>}
 */
function resolvedActivities(subject) {
  const data = recordOf(recordOf(subject).data);
  const resolvedByRef = new Map();
  for (const detail of recordsOf(data.operationsDetail)) {
    if (detail.resolved === true && typeof detail.operationRef === 'string' && typeof detail.resolvedEntityId === 'string') {
      resolvedByRef.set(detail.operationRef, detail.resolvedEntityId);
    }
  }
  const activities = [];
  for (const activity of recordsOf(data.activities)) {
    // An unresolved step keeps its place as `undefined`, so the pairs formed below are the pairs
    // the author wrote. Dropping it would make its two neighbours adjacent and report an order
    // nobody stated.
    const steps = recordsOf(activity.steps).map((step) => {
      const ref = typeof step.operation_ref === 'string' ? step.operation_ref : undefined;
      const id = ref ? resolvedByRef.get(ref) : undefined;
      return ref && id ? { ref, id } : undefined;
    });
    if (steps.length > 1) activities.push({ activityId: String(activity.id ?? activity.name ?? '?'), steps });
  }
  return activities;
}

/**
 * The declared causal edges as two maps: `produces` (source -> targets) and `reactsTo`
 * (reactor -> the events it reacts to, and integration event -> the domain events it translates). Both relation spellings are read, `source` / `target` and
 * `source_entity_id` / `target_entity_id`, so the rule holds whichever model hands it relations.
 * A third map, `alternativeProducers` (target -> the operations that produce it with mode `one_of`
 * or `any`), answers whether two targets are alternative outcomes of one operation.
 *
 * @param {{ relations?: unknown[] }} model
 */
export function causalEdges(model) {
  const produces = new Map();
  const reactsTo = new Map();
  const alternativeProducers = new Map();
  const add = (map, from, to) => {
    if (typeof from !== 'string' || typeof to !== 'string') return;
    if (!map.has(from)) map.set(from, new Set());
    map.get(from).add(to);
  };
  for (const relation of recordsOf(model.relations)) {
    const from = relation.source ?? relation.source_entity_id;
    const to = relation.target ?? relation.target_entity_id;
    if (relation.type === 'produces') {
      add(produces, from, to);
      if (ALTERNATIVE_MODES.has(recordOf(relation.data).mode ?? 'any')) add(alternativeProducers, to, from);
    } else if (relation.type === 'reacts_to' || relation.type === 'translates') add(reactsTo, from, to);
  }
  const has = (map, from, to) => map.get(from)?.has(to) === true;
  /** `a` leads to `b`: directly, through an event `b` reacts to, or because `b` reacts to `a`. */
  const forward = (a, b) => {
    if (has(produces, a, b) || has(reactsTo, b, a)) return true;
    for (const event of produces.get(a) ?? []) if (has(reactsTo, b, event)) return true;
    return false;
  };
  /** `a` and `b` are distinct outcomes one operation produces as alternatives. */
  const alternatives = (a, b) => {
    if (a === b) return false;
    const producersOfB = alternativeProducers.get(b);
    if (!producersOfB) return false;
    for (const producer of alternativeProducers.get(a) ?? []) if (producersOfB.has(producer)) return true;
    return false;
  };
  return { forward, alternatives };
}

/**
 * @param {import('@archally/semantic-checker').CheckableModel} model
 * @param {unknown} subject
 */
function classifyPairs(model, subject) {
  const { forward, alternatives } = causalEdges(model);
  const reversed = [];
  let edgeless = 0;
  let pairs = 0;
  for (const activity of resolvedActivities(subject)) {
    for (let index = 1; index < activity.steps.length; index++) {
      const first = activity.steps[index - 1];
      const second = activity.steps[index];
      if (!first || !second || first.id === second.id) continue;
      const ahead = forward(first.id, second.id);
      const behind = forward(second.id, first.id);
      // Two alternative outcomes no edge joins are not a pair the domain should join.
      if (!ahead && !behind && alternatives(first.id, second.id)) continue;
      pairs++;
      if (behind && !ahead) reversed.push(`${activity.activityId}: ${first.ref} then ${second.ref}`);
      else if (!ahead && !behind) edgeless++;
    }
  }
  return { reversed, edgeless, pairs };
}

/**
 * Two adjacent steps in the opposite order to a declared causal edge.
 *
 * @type {import('@archally/semantic-checker').CustomRuleFunction}
 */
export function activityStepsReverseCausalEdge(model, subject) {
  const { reversed } = classifyPairs(model, subject);
  if (reversed.length === 0) return { ok: true };
  return { ok: false, context: { count: String(reversed.length), pairs: reversed } };
}

/**
 * How many adjacent steps no declared causal edge joins, out of the eligible pairs: every adjacent
 * pair of resolved, distinct steps except two alternative outcomes of one operation that no edge
 * joins. Advisory: a counted pair is usually a person acting next or a read running.
 *
 * @type {import('@archally/semantic-checker').CustomRuleFunction}
 */
export function activityStepsWithoutCausalEdge(model, subject) {
  const { edgeless, pairs } = classifyPairs(model, subject);
  if (edgeless === 0) return { ok: true };
  return { ok: false, context: { count: String(edgeless), pairs: String(pairs) } };
}
