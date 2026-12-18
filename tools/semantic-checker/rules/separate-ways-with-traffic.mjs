const cache = new WeakMap();
const pair = (a, b) => JSON.stringify([a, b].sort());

/** A separate-ways declaration can be contradicted by observed traffic across the pair. */
export function separateWaysTrafficConflict(relationship, hasTraffic) {
  return relationship === 'separate-ways' ? hasTraffic : null;
}

function indexOf(model) {
  const cached = cache.get(model);
  if (cached) return cached;
  const contexts = new Map(model.entities.filter(entity => entity.type === 'Context')
    .map(entity => [entity.id, entity.displayId ?? entity.id]));
  const traffic = new Set();
  const declarations = new Map();
  for (const edge of model.relations) {
    if (!contexts.has(edge.source) || !contexts.has(edge.target) || edge.source === edge.target) continue;
    if (edge.type === 'contract_traffic' && edge.data?.operation_count > 0) {
      traffic.add(pair(edge.source, edge.target));
    }
    if (edge.type === 'context_depends_on' && separateWaysTrafficConflict(edge.data?.relationship, true)) {
      const targets = declarations.get(edge.source) ?? new Set();
      targets.add(edge.target);
      declarations.set(edge.source, targets);
    }
  }
  const index = { contexts, traffic, declarations };
  cache.set(model, index);
  return index;
}

export function separateWaysWithTraffic(model, subject) {
  const { contexts, traffic, declarations } = indexOf(model);
  const targets = [...(declarations.get(subject.id) ?? [])]
    .filter(target => traffic.has(pair(subject.id, target)))
    .map(target => contexts.get(target))
    .sort();
  return targets.length ? { ok: false, context: { targets: targets.join(', ') } } : { ok: true };
}
