const ownerTypes = new Map([['team', 'Team'], ['department', 'Department'], ['party', 'Party']]);
const cache = new WeakMap();

function candidatesOf(model) {
  const cached = cache.get(model);
  if (cached) return cached;
  const entities = new Map(model.entities.map(entity => [entity.id, entity]));
  const candidates = new Map();
  for (const edge of model.relations) {
    const source = edge.source ?? edge.source_entity_id;
    const targetId = edge.target ?? edge.target_entity_id;
    if (edge.type !== 'owned_by' || entities.get(source)?.type !== 'Context') continue;
    const target = entities.get(targetId);
    const arm = edge.data?.arm;
    if (!target || target.type !== ownerTypes.get(arm)) continue;
    const claims = candidates.get(source) ?? { explicit: new Map(), inherited: new Map() };
    const owners = edge.data.inherited === true ? claims.inherited : claims.explicit;
    owners.set(target.id, `${arm}: ${target.displayId ?? target.id}`);
    candidates.set(source, claims);
  }
  cache.set(model, candidates);
  return candidates;
}

export function contextOwnerAmbiguous(model, subject) {
  const claims = candidatesOf(model).get(subject.id);
  if (!claims) return { ok: true };
  const basis = claims.explicit.size || subject.data?.owned_by ? 'explicit' : 'inherited';
  const owners = claims[basis];
  return owners.size > 1
    ? { ok: false, context: { basis, owners: [...owners.values()].sort().join(', ') } }
    : { ok: true };
}
