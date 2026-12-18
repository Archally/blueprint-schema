const relationTypes = new Map([
  ['ordering_operation', 'operations'],
  ['ordering_requires', 'requires'],
  ['ordering_enables', 'enables'],
  ['ordering_parallel_with', 'peers'],
]);
const cache = new WeakMap();

function setup(model) {
  const cached = cache.get(model);
  if (cached) return cached;
  const labels = new Map();
  const constraints = new Map();
  for (const entity of model.entities ?? []) {
    if (entity.type === 'Operation') labels.set(entity.id, entity.displayId ?? entity.id);
    if (entity.type !== 'Dynamics' || entity.data?._dynamics_family !== 'ordering') continue;
    const condition = typeof entity.data.condition === 'string' ? entity.data.condition.trim() : '';
    constraints.set(entity.id, { condition, operations: new Set(), requires: new Set(), enables: new Set(), peers: new Set() });
  }
  for (const relation of model.relations ?? []) {
    const field = relationTypes.get(relation.type);
    const constraint = constraints.get(relation.source ?? relation.source_entity_id);
    const operation = relation.target ?? relation.target_entity_id;
    if (field && constraint && labels.has(operation)) constraint[field].add(operation);
  }

  const graphs = new Map([['', new Map()]]);
  for (const constraint of constraints.values()) {
    constraint.edges = [];
    for (const operation of constraint.operations) {
      for (const required of constraint.requires) constraint.edges.push([required, operation, 'requires']);
      for (const enabled of constraint.enables) constraint.edges.push([operation, enabled, 'enables']);
    }
    const graph = graphs.get(constraint.condition) ?? new Map();
    for (const [from, to] of constraint.edges) {
      const targets = graph.get(from) ?? new Set();
      targets.add(to);
      graph.set(from, targets);
    }
    graphs.set(constraint.condition, graph);
  }
  const state = { constraints, labels, contexts: new Map([...graphs].map(([condition, graph]) =>
    [condition, precedence(graphs.get(''), graph)])) };
  cache.set(model, state);
  return state;
}

function precedence(unconditional, conditional) {
  const cacheByOrigin = new Map();
  const targetsOf = (id) => [...(unconditional.get(id) ?? []), ...(conditional.get(id) ?? [])];
  return (from, to) => {
    let targets = cacheByOrigin.get(from);
    if (!targets) {
      targets = new Set(targetsOf(from));
      for (const id of targets) {
        for (const target of targetsOf(id)) targets.add(target);
      }
      cacheByOrigin.set(from, targets);
    }
    return targets.has(to);
  };
}

/** @type {import('@archally/semantic-checker').CustomRuleFunction} */
export function orderingPrecedenceConflict(model, subject) {
  const { constraints, contexts, labels } = setup(model);
  const own = constraints.get(subject.id);
  if (!own) return { ok: true };

  // With prose guards, only an exact shared condition or an unconditional edge proves overlap.
  const active = own.condition ? [contexts.get(own.condition)] : [...contexts.values()];
  const conflicts = new Set();
  for (const [from, to, field] of own.edges) {
    if (!active.some((precedes) => precedes(to, from))) continue;
    conflicts.add(`${field}: ${labels.get(from)} before ${labels.get(to)} creates a cycle`);
  }
  for (const operation of own.operations) {
    for (const peer of own.peers) {
      if (operation === peer) continue;
      const forward = active.some((precedes) => precedes(operation, peer));
      const reverse = active.some((precedes) => precedes(peer, operation));
      if (forward) conflicts.add(`can_parallel_with: concurrency conflicts with ${labels.get(operation)} before ${labels.get(peer)}`);
      if (reverse) conflicts.add(`can_parallel_with: concurrency conflicts with ${labels.get(peer)} before ${labels.get(operation)}`);
    }
  }
  return conflicts.size ? { ok: false, context: { conflicts: [...conflicts].join('. ') } } : { ok: true };
}
