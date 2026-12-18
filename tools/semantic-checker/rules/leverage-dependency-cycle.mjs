import { stronglyConnectedComponents } from './goal-requires-cycle.mjs';

const cache = new WeakMap();

// Breadth-first search inside the component yields a short directed path back to its start.
function cycleWitness(start, adjacency, members) {
  const previous = new Map([[start, null]]);
  const queue = [start];
  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index];
    for (const target of adjacency.get(current) ?? []) {
      if (!members.has(target)) continue;
      if (target === start && (current !== start || members.size === 1)) {
        const path = [];
        for (let step = current; step !== null; step = previous.get(step)) {
          path.push(step);
        }
        return [...path.reverse(), start];
      }
      if (previous.has(target)) continue;
      previous.set(target, current);
      queue.push(target);
    }
  }
}

function label(entity) {
  const id = entity.displayId ?? entity.id;
  const title = entity.data?.title ?? entity.term;
  return title && title !== id ? `${id} (${title})` : id;
}

function cycleIndex(model) {
  const cached = cache.get(model);
  if (cached) return cached;

  const points = new Map(model.entities
    .filter(entity => entity.type === 'LeveragePoint')
    .map(entity => [entity.id, entity]));
  const prerequisites = new Map();
  for (const { type, source, target } of model.relations) {
    if (type !== 'leverage_depends_on') continue;
    if (!points.has(source) || !points.has(target)) continue;
    const targets = prerequisites.get(source) ?? new Set();
    targets.add(target);
    prerequisites.set(source, targets);
  }

  const nodes = [...prerequisites.keys()].sort();
  const adjacency = new Map(nodes.map(id => [id, [...prerequisites.get(id)].sort()]));
  const cycles = new Map();
  for (const component of stronglyConnectedComponents(nodes, adjacency)) {
    const members = component.sort();
    const [start] = members;
    if (members.length === 1 && !prerequisites.get(start)?.has(start)) continue;
    const witness = cycleWitness(start, adjacency, new Set(members));
    cycles.set(start, {
      path: '/depends_on',
      members: members.map(id => label(points.get(id))).join(', '),
      witness: witness.map(id => label(points.get(id))).join(' → '),
    });
  }
  cache.set(model, cycles);
  return cycles;
}

export function leverageDependencyCycle(model, subject) {
  const context = cycleIndex(model).get(subject.id);
  return context ? { ok: false, context } : { ok: true };
}
