/**
 * The graph resolves `when.operation` to a `test_case_act` edge. Compare its target with the shared
 * test-owned pairs by internal ID so a typed ID and a domain key can name the same operation.
 * Only a direct pair for the invoked operation covers the act. Operation examples and operations
 * reached through a validated use case or process supply no such pair.
 * Reference validation handles acts that name an undeclared operation.
 */

import { testOwnedCoverage } from './coverage-evidence.mjs';

const ACT = 'test_case_act';
const PLACEHOLDER = 'Missing';

/** @type {WeakMap<object, { byId: Map<string, any>, actOf: Map<string, string> }>} */
const cache = new WeakMap();

/** @param {any} relation */
const sourceOf = (relation) => relation?.source ?? relation?.source_entity_id;
/** @param {any} relation */
const targetOf = (relation) => relation?.target ?? relation?.target_entity_id;

/** @param {any} model */
function index(model) {
  const cached = cache.get(model);
  if (cached) return cached;

  /** @type {Map<string, any>} */
  const byId = new Map();
  for (const entity of model.entities ?? []) byId.set(entity.id, entity);

  /** @type {Map<string, string>} test case id -> the operation its act invokes. */
  const actOf = new Map();
  for (const relation of model.relations ?? []) {
    if (relation.type !== ACT) continue;
    const source = sourceOf(relation);
    const target = targetOf(relation);
    if (typeof source !== 'string' || typeof target !== 'string') continue;
    actOf.set(source, target);
  }

  const built = { byId, actOf };
  cache.set(model, built);
  return built;
}

const labelOf = (entity) => entity?.data?.id ?? entity?.displayId ?? entity?.id ?? '?';

/** A test case whose act invokes an operation it does not list under `validates.operations`. */
export const testCaseActNotValidated = (model, subject) => {
  const written = subject?.data?.when?.operation;
  if (typeof written !== 'string' || written.trim().length === 0) return { ok: true };

  const { byId, actOf } = index(model);
  const act = actOf.get(subject.id);
  if (act === undefined) return { ok: true };
  const operation = byId.get(act);
  if (!operation || operation.type === PLACEHOLDER) return { ok: true };
  if (testOwnedCoverage(model).targetsByTest.get(subject.id)?.has(act)) return { ok: true };

  return {
    ok: false,
    context: {
      subject: labelOf(subject),
      subject_name: subject?.data?.name ?? subject?.name ?? subject?.displayId ?? '',
      operation: written,
    },
  };
};
