import { areDocumentCounterparts, documentEnds } from './document-counterpart.mjs';

const cache = new WeakMap();

function add(index, key, value) {
  const values = index.get(key) ?? new Set();
  values.add(value);
  index.set(key, values);
}

function indexOf(model) {
  const cached = cache.get(model);
  if (cached) return cached;
  const byId = new Map((model.entities ?? []).map(entity => [entity.id, entity]));
  const stores = new Map();
  const resources = new Map();
  const documents = new Map();
  for (const { type, source, target } of model.relations ?? []) {
    if (type === 'contract_store') add(stores, source, target);
    if (type === 'uses_resource' && byId.get(target)?.type === 'InfraResource') add(resources, source, target);
    if (type === 'contract_reads' || type === 'contract_writes') add(documents, source, target);
  }
  const state = { byId, stores, resources, documents };
  cache.set(model, state);
  return state;
}

function declaredStore(state, contract) {
  const stores = state.stores.get(contract.id);
  if (stores?.size !== 1) return undefined;
  const [store] = stores;
  return state.byId.get(store)?.type === 'InfraResource' ? store : undefined;
}

function difference(state, first, second) {
  const firstStore = declaredStore(state, first.contract);
  const secondStore = declaredStore(state, second.contract);
  // An explicit but unresolved reference belongs to reference validation.
  if ((first.contract.data?.store_ref && !firstStore) || (second.contract.data?.store_ref && !secondStore)) return null;

  if (firstStore && secondStore) {
    return firstStore === secondStore ? null : [[labelOf(state, firstStore)], [labelOf(state, secondStore)]];
  }

  if (firstStore || secondStore) {
    const firstResources = firstStore ? new Set([firstStore]) : resolvedResources(state, first.service);
    const secondResources = secondStore ? new Set([secondStore]) : resolvedResources(state, second.service);
    if (!firstResources?.size || !secondResources?.size) return null;
    if ([...firstResources].some(ref => secondResources.has(ref))) return null;
    return [
      [...firstResources].map(ref => labelOf(state, ref)),
      [...secondResources].map(ref => labelOf(state, ref)),
    ];
  }

  // With neither store declared, compare the pre-existing service inventories at the same level.
  const firstInventory = serviceInventory(state, first.service);
  const secondInventory = serviceInventory(state, second.service);
  if (!firstInventory || !secondInventory || firstInventory.field !== secondInventory.field) return null;
  if (firstInventory.ids.some(ref => secondInventory.ids.includes(ref))) return null;
  const labels = ids => firstInventory.field === 'resource_refs' ? ids.map(id => labelOf(state, id)) : ids;
  return [labels(firstInventory.ids), labels(secondInventory.ids)];
}

function resourceRefs(data) {
  return Array.isArray(data?.resource_refs) ? data.resource_refs.filter(isString) : [];
}

function resolvedResources(state, service) {
  const resources = state.resources.get(service);
  if (!resources?.size) return undefined;
  // The graph supplies resource identity. The authored list tells us whether resolution is complete.
  const labels = new Set([...resources].map(id => labelOf(state, id)));
  const refs = resourceRefs(state.byId.get(service)?.data);
  return refs.every(ref => labels.has(ref)) ? resources : undefined;
}

function serviceInventory(state, service) {
  const data = state.byId.get(service)?.data;
  if (resourceRefs(data).length) {
    const resources = resolvedResources(state, service);
    return resources ? { field: 'resource_refs', ids: [...resources] } : null;
  }
  const needs = Array.isArray(data?.needs) ? data.needs.map(need => need?.id).filter(isString) : [];
  if (needs.length > 0) return { field: 'needs', ids: needs };
  return null;
}

const isString = value => typeof value === 'string' && value.length > 0;
const labelOf = (state, id) => state.byId.get(id)?.displayId ?? id;
const sortedLabels = ids => [...new Set(ids)].sort().join(', ');

export function sharedStoreWithoutCommonResource(model, subject) {
  if (subject.data?._contractType !== 'shareddata') return { ok: true };
  const state = indexOf(model);
  const differences = new Set();

  for (const document of state.documents.get(subject.id) ?? []) {
    const { readers, writers } = documentEnds(model, document);
    for (const [ends, counterparts] of [[readers, writers], [writers, readers]]) {
      const mine = ends.find(end => end.contract.id === subject.id);
      if (!mine) continue;
      for (const other of counterparts) {
        if (!areDocumentCounterparts(mine, other)) continue;
        const stores = difference(state, mine, other);
        if (!stores) continue;
        const [own, counterpart] = stores;
        differences.add(
          `"${labelOf(state, document)}" with "${labelOf(state, other.contract.id)}": ${sortedLabels(own)} versus ${sortedLabels(counterpart)}`,
        );
      }
    }
  }

  if (differences.size === 0) return { ok: true };
  return { ok: false, context: { differences: [...differences].sort().join('. ') } };
}
