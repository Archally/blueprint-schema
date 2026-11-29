/**
 * A story whose operations include no event.
 *
 * A story's steps are kept on the entity as `data.operationsDetail`, one entry per step with the
 * operation it resolved to - the model builder writes them for both the `operations[]` and the
 * `activities[]` spellings, so this reads one shape for every schema line. The subject is the
 * story; the check follows each resolved id to its operation and asks for its `kind`.
 *
 * Only a step that declares an operation reference (`operationRef`) is an operation. A step
 * without one is an activity without an operation, such as human work: it is neither counted nor
 * reported. A declared reference that does not resolve is neither an event nor evidence of one: it
 * is counted in the operations and reported under its own kind, `unresolved`, so a story whose
 * only event is a dangling ref is still reported here rather than passing on a reference nothing
 * declares.
 */

/** @param {unknown} entity @returns {Array<Record<string, unknown>>} */
function stepsOf(entity) {
  const data = entity && typeof entity === 'object' ? /** @type {Record<string, unknown>} */ (entity).data : null;
  const steps = data && typeof data === 'object' ? /** @type {Record<string, unknown>} */ (data).operationsDetail : null;
  return Array.isArray(steps) ? steps.filter((step) => step && typeof step === 'object') : [];
}

/** @param {Record<string, unknown>} step @returns {boolean} */
function declaresOperation(step) {
  const reference = step.operationRef;
  return typeof reference === 'string' && reference.length > 0;
}

/**
 * Satisfied when at least one resolved step is an event, or when at least one resolved step's
 * operation is the source of a `produces` relation - the model has then stated an outcome even
 * though the story did not spell it - or when no step declares an operation reference (an
 * activity without an operation can describe human work).
 *
 * The `produces` clause reads only the relation's source: neither the kind of the producing
 * operation nor the kind of what it produces is checked. It keeps this rule about ABSENCE rather
 * than about spelling: a story whose command produces an outcome already has one, and reporting
 * it would push authors into restating what the domain layer already says.
 *
 * @type {import('@archally/semantic-checker').CustomRuleFunction}
 */
export function storyWithoutEvent(model, subject) {
  const steps = stepsOf(subject).filter(declaresOperation);
  if (steps.length === 0) return { ok: true };
  const kindOf = new Map(
    (model.entities ?? [])
      .filter((entity) => entity.type === 'Operation')
      .map((entity) => [entity.id, String((entity.data ?? {}).kind ?? 'unknown')]),
  );
  // A relation's source is read from `source` (the checker's spelling) or `source_entity_id`
  // (the model builder's spelling), so the rule holds whichever model hands it relations.
  const produces = new Set(
    (model.relations ?? [])
      .filter((relation) => relation.type === 'produces')
      .map((relation) => relation.source ?? relation.source_entity_id),
  );
  const kinds = new Map();
  for (const step of steps) {
    const id = typeof step.resolvedEntityId === 'string' ? step.resolvedEntityId : undefined;
    const kind = id && kindOf.has(id) ? kindOf.get(id) : 'unresolved';
    if (kind === 'event') return { ok: true };
    if (id && produces.has(id)) return { ok: true };
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  }
  return {
    ok: false,
    context: {
      operations: String(steps.length),
      kinds: [...kinds].map(([kind, count]) => `${count} ${kind}`),
    },
  };
}
