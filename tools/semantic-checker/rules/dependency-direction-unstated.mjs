const directional = new Set([
  'customer-supplier', 'conformist', 'anticorruption-layer', 'open-host-service', 'published-language',
]);
const cache = new WeakMap();

export function needsDependencyDirection(relationship, direction) {
  return directional.has(relationship) && !direction;
}

function indexOf(model) {
  const cached = cache.get(model);
  if (cached) return cached;
  const contexts = new Map(model.entities.filter(entity => entity.type === 'Context')
    .map(entity => [entity.id, entity.displayId ?? entity.id]));
  const unstated = new Map();
  for (const edge of model.relations) {
    if (edge.type !== 'context_depends_on' || !contexts.has(edge.source) || !contexts.has(edge.target)) continue;
    if (!needsDependencyDirection(edge.data?.relationship, edge.data?.direction)) continue;
    const targets = unstated.get(edge.source) ?? new Set();
    targets.add(contexts.get(edge.target));
    unstated.set(edge.source, targets);
  }
  cache.set(model, unstated);
  return unstated;
}

export function dependencyDirectionUnstated(model, subject) {
  const targets = indexOf(model).get(subject.id);
  return targets ? { ok: false, context: { targets: [...targets].sort().join(', ') } } : { ok: true };
}
