import { capabilityDeclaredId, capabilityName } from './capability-parentage.mjs';

/** @typedef {Parameters<typeof import('./capability-parentage.mjs').capabilityParentIndex>[0]} Model */

const cache = new WeakMap();

/** @param {Model} model */
function streamMembership(model) {
  const cached = cache.get(model);
  if (cached) return cached;
  const capabilities = new Set(model.entities.filter(entity => entity.type === 'Capability').map(entity => entity.id));
  const streams = model.entities.filter(entity => entity.type === 'ValueStream');
  const streamHandles = new Set(streams.map(entity => entity.id));
  const declarations = new Map();
  for (const stream of streams) {
    const id = capabilityDeclaredId(stream);
    const matches = declarations.get(id) ?? [];
    matches.push(stream);
    declarations.set(id, matches);
  }
  const stagesByCapability = new Map();
  for (const relation of model.relations ?? []) {
    if (relation.type !== 'value_stream_capability') continue;
    const stream = relation.source ?? relation.source_entity_id;
    const capability = relation.target ?? relation.target_entity_id;
    if (!streamHandles.has(stream) || !capabilities.has(capability)) continue;
    const stages = stagesByCapability.get(capability) ?? new Set();
    stages.add(stream);
    stagesByCapability.set(capability, stages);
  }
  const result = { declarations, stagesByCapability };
  cache.set(model, result);
  return result;
}

/**
 * Backlinks are optional claims of participation. The builder's stream edges already represent
 * the union of stage capability lists, regardless of which stage produced a retained edge.
 * @param {Model} model
 * @param {Parameters<typeof capabilityName>[0]} subject
 */
export function capabilityStreamDisagrees(model, subject) {
  const refs = subject.data?.value_stream_refs;
  if (!Array.isArray(refs) || !refs.length) return { ok: true };
  const { declarations, stagesByCapability } = streamMembership(model);
  const effective = stagesByCapability.get(subject.id);
  const unsupported = [];
  for (const ref of new Set(refs)) {
    const matches = declarations.get(ref);
    if (matches?.length !== 1 || effective?.has(matches[0].id)) continue;
    unsupported.push(capabilityName(matches[0]));
  }
  if (!unsupported.length) return { ok: true };
  return { ok: false, context: { capability: capabilityName(subject), streams: unsupported.sort().join(', ') } };
}
