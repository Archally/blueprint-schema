// @ts-check
/**
 * A use case marked `goal_level: subfunction` that no use case includes.
 *
 * A subfunction supports a user goal and is usually reached through another use case's `includes`.
 * The model builder draws each `includes` entry as a `use_case_includes` edge from the including use
 * case to the included one; an entry that resolves to no single use case points at a placeholder
 * instead. This rule counts only edges into this use case from a declared use case, so an
 * unresolved `includes` never satisfies it. An `extends` edge does not count: extending adds
 * behaviour under a condition, which is not how a subfunction is reached.
 *
 * Silent where `goal_level` is absent or names another level, so a model that never states a level
 * is unchanged, and on a line whose schema has no goal level.
 */

const USE_CASE_INCLUDES = 'use_case_includes';

const cache = new WeakMap();

/**
 * The internal ids of the use cases that a declared use case includes.
 *
 * @param {any} model
 * @returns {Set<string>}
 */
function includedUseCases(model) {
  const cached = cache.get(model);
  if (cached) {
    return cached;
  }
  const useCases = new Set((model.entities ?? []).filter((entity) => entity.type === 'UseCase').map((entity) => entity.id));
  const included = new Set();
  for (const relation of model.relations ?? []) {
    if (relation.type !== USE_CASE_INCLUDES) {
      continue;
    }
    if (!useCases.has(relation.source)) {
      continue;
    }
    if (!useCases.has(relation.target)) {
      continue;
    }
    included.add(relation.target);
  }
  cache.set(model, included);
  return included;
}

/**
 * @type {import('@archally/semantic-checker').CustomRuleFunction}
 */
export function subfunctionNotIncluded(model, subject) {
  const data = subject && typeof subject === 'object' && subject.data && typeof subject.data === 'object'
    ? /** @type {Record<string, unknown>} */ (subject.data)
    : {};
  if (data.goal_level !== 'subfunction') {
    return { ok: true };
  }
  if (includedUseCases(model).has(subject.id)) {
    return { ok: true };
  }
  return { ok: false };
}
