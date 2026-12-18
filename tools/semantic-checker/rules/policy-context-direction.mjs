import { policyHostsOf } from './policy-hosts.mjs';

const pairOf = (left, right) => JSON.stringify([left, right].sort());
const cache = new WeakMap();

function add(index, key, value) {
  const values = index.get(key) ?? [];
  values.push(value);
  index.set(key, values);
}

function indexOf(model) {
  const cached = cache.get(model);
  if (cached) return cached;
  const entities = new Map(model.entities.map(entity => [entity.id, entity]));
  const dependencies = new Map();
  const traffic = new Map();
  const contexts = new Map();
  const serviceContexts = new Map();
  const imports = new Set();
  const reactions = new Map();

  for (const edge of model.relations) {
    const sourceType = entities.get(edge.source)?.type;
    const targetType = entities.get(edge.target)?.type;
    if (sourceType === 'Context' && targetType === 'Context') {
      const pair = pairOf(edge.source, edge.target);
      if (edge.type === 'context_depends_on') add(dependencies, pair, edge);
      if (edge.type === 'contract_traffic') add(traffic, pair, edge);
    }
    if (edge.type === 'handled_by' && sourceType === 'Operation' && targetType === 'Context') {
      add(contexts, edge.source, edge.target);
    }
    if (edge.type === 'contains' && sourceType === 'Context' && targetType === 'Service') {
      serviceContexts.set(edge.target, edge.source);
    }
    if (edge.type === 'reacts_to' && sourceType === 'Operation' && targetType === 'Operation') {
      add(reactions, edge.source, edge);
    }
  }
  for (const edge of model.relations) {
    if (edge.type !== 'service_imports') continue;
    const source = serviceContexts.get(edge.source);
    const target = serviceContexts.get(edge.target);
    if (source && target && source !== target) imports.add(pairOf(source, target));
  }
  const index = { entities, dependencies, traffic, contexts, imports, reactions };
  cache.set(model, index);
  return index;
}

function mismatchReason(index, reactor, trigger) {
  const pair = pairOf(reactor, trigger);
  const declarations = index.dependencies.get(pair);
  if (declarations) {
    const { reason } = policyHostsOf(reactor, trigger, declarations.map(edge => ({
      from: edge.source, to: edge.target, relationship: edge.data?.relationship, direction: edge.data?.direction,
    })));
    if (reason === 'points-the-other-way') return 'reactor is upstream on every compatible dependency';
    return reason ? 'no compatible dependency' : null;
  }
  const traffic = index.traffic.get(pair);
  if (traffic) {
    const { reason } = policyHostsOf(reactor, trigger, traffic.map(edge => ({
      from: edge.source, to: edge.target, derived: true,
    })));
    return reason ? 'reactor is upstream in contract traffic' : null;
  }
  return index.imports.has(pair) ? null : 'no compatible dependency, traffic or import';
}

export function policyContextDirection(model, subject) {
  const index = indexOf(model);
  const claims = new Set();
  const label = id => index.entities.get(id)?.displayId ?? id;
  for (const edge of index.reactions.get(subject.id) ?? []) {
    for (const reactor of index.contexts.get(subject.id) ?? []) {
      for (const trigger of index.contexts.get(edge.target) ?? []) {
        if (reactor === trigger) continue;
        const reason = mismatchReason(index, reactor, trigger);
        if (!reason) continue;
        claims.add(`${label(edge.target)} (${label(reactor)} reacting to ${label(trigger)}: ${reason})`);
      }
    }
  }
  return claims.size ? { ok: false, context: { claims: [...claims].sort().join('; ') } } : { ok: true };
}
