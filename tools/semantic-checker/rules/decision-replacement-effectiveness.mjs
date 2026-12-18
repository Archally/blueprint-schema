const AGREED = new Set(['accepted', 'landed']);
const cache = new WeakMap();

/**
 * Index effective successors by the decision they replace. Built edges already resolve both
 * authored link forms to the same directed pair. Only agreement establishes effectiveness.
 */
export function effectiveDecisionSuccessors(model, target) {
  let successors = cache.get(model);
  if (!successors) {
    const decisions = new Map((model.entities ?? []).filter(({ type }) => type === 'Decision')
      .map((entity) => [entity.id, entity]));
    successors = new Map();
    for (const { source, target, type } of model.relations ?? []) {
      if (type !== 'decision_supersedes' || source === target || !decisions.has(target)) continue;
      const successor = decisions.get(source);
      if (!AGREED.has(successor?.data?.status)) continue;
      const replacements = successors.get(target) ?? new Set();
      replacements.add(successor.displayId ?? successor.data?.id ?? source);
      successors.set(target, replacements);
    }
    cache.set(model, successors);
  }
  return successors.get(target);
}
