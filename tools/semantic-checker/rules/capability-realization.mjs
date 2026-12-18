import { capabilityName, capabilityParentIndex } from './capability-parentage.mjs';

/** @typedef {Parameters<typeof capabilityParentIndex>[0]} Model */

const cache = new WeakMap();

/**
 * A resolved operation establishes modeled realization. A resource explicitly serving a
 * realizing context can also establish realization through a positive IaC locator.
 * Keep planned/gap locators and resources with no qualifying relation out of the proof.
 * @param {Model} model
 * @returns {ReadonlySet<string>} Exact handles with realization in their resolved subtree.
 */
export function realizedCapabilityHandles(model) {
  const cached = cache.get(model);
  if (cached) return cached;
  const { byHandle, parents, uncertain } = capabilityParentIndex(model);
  const entities = new Map(model.entities.map(entity => [entity.id, entity]));
  const contextsWithIac = new Set();
  for (const relation of model.relations ?? []) {
    if (relation.type !== 'resource_serves_context') continue;
    const source = entities.get(relation.source ?? relation.source_entity_id);
    const target = entities.get(relation.target ?? relation.target_entity_id);
    if (source?.type !== 'InfraResource' || target?.type !== 'Context') continue;
    const refs = source.data?.iac_refs;
    if (Array.isArray(refs) && refs.some(ref => typeof ref?.locator === 'string'
      && ref.locator.trim() && ref.role !== 'planned' && ref.role !== 'gap')) {
      contextsWithIac.add(target.id);
    }
  }

  const queue = [];
  for (const relation of model.relations ?? []) {
    const source = relation.source ?? relation.source_entity_id;
    const target = relation.target ?? relation.target_entity_id;
    if (!byHandle.has(source)) continue;
    if (relation.type === 'capability_operation' && entities.get(target)?.type === 'Operation') queue.push(source);
    if (relation.type === 'capability_realized_in' && contextsWithIac.has(target)) queue.push(source);
  }
  const realized = new Set();
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const handle = queue[cursor];
    if (realized.has(handle)) continue;
    realized.add(handle);
    if (uncertain.has(handle)) continue;
    const candidates = parents.get(handle);
    if (candidates?.size === 1) queue.push(...candidates);
  }
  cache.set(model, realized);
  return realized;
}

/**
 * This warning is about an explicit realization claim. The older operation-only readiness info
 * also applies to capability maps that declare no realization links at all.
 * @param {Model} model
 * @param {Parameters<typeof capabilityName>[0]} subject
 */
export function capabilityRealizationUnresolved(model, subject) {
  const data = subject.data;
  const claims = ['operations', 'realized_in'].filter(key => Array.isArray(data?.[key]) && data[key].length);
  if (!claims.length || realizedCapabilityHandles(model).has(subject.id)) return { ok: true };
  return { ok: false, context: { capability: capabilityName(subject), claims: claims.map(key => `/${key}`).join(', ') } };
}
