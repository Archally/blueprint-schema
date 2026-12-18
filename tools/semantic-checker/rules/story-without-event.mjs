import { producedOperations } from './produced-operations.mjs';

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
 * Satisfied by a resolved event step or a resolved event produced by a step operation.
 * Reference-free activities do not enter the event check.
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
  const kinds = new Map();
  for (const step of steps) {
    const id = typeof step.resolvedEntityId === 'string' ? step.resolvedEntityId : undefined;
    const kind = id && kindOf.has(id) ? kindOf.get(id) : 'unresolved';
    if (kind === 'event') return { ok: true };
    if (id && [...producedOperations(model, id)].some((target) => target.data?.kind === 'event')) return { ok: true };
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
