import { stronglyConnectedComponents } from './goal-requires-cycle.mjs';

const cache = new WeakMap();

function cyclesOf(model) {
  const cached = cache.get(model);
  if (cached) return cached;
  const labels = new Map(model.entities.filter(entity => entity.type === 'VisualComponent')
    .map(entity => [entity.id, entity.displayId ?? entity.id]));
  const adjacency = new Map();
  for (const { source, target, type } of model.relations) {
    if (type !== 'visual_component_supersedes' || !labels.has(source) || !labels.has(target)) continue;
    const targets = adjacency.get(source) ?? [];
    targets.push(target);
    adjacency.set(source, targets);
  }
  const cycles = new Map();
  for (const region of stronglyConnectedComponents([...adjacency.keys()], adjacency)) {
    if (region.length < 2) continue;
    const members = region.sort((left, right) =>
      labels.get(left).localeCompare(labels.get(right), 'en') || left.localeCompare(right, 'en'));
    cycles.set(members[0], members.map(id => labels.get(id)).join(', '));
  }
  cache.set(model, cycles);
  return cycles;
}

export function visualComponentSupersedesCycle(model, subject) {
  const members = cyclesOf(model).get(subject.id);
  return members ? { ok: false, context: { members } } : { ok: true };
}
