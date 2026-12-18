import { stronglyConnectedComponents } from './goal-requires-cycle.mjs';
import { roadmapField } from './roadmap-endpoints.mjs';
import { prerequisiteField, roadmapLabel, roadmapRelations } from './roadmap-relations.mjs';

const cache = new WeakMap();

function cyclesByRepresentative(model) {
  const cached = cache.get(model);
  if (cached) return cached;

  const { entities, prerequisites } = roadmapRelations(model);
  const nodes = [...prerequisites.keys()].sort();
  const adjacency = new Map(nodes.map(id => [id, [...prerequisites.get(id)].sort()]));
  const cycles = new Map();

  for (const component of stronglyConnectedComponents(nodes, adjacency)) {
    const members = component.sort();
    const [representative] = members;
    if (members.length === 1 && !prerequisites.get(representative)?.has(representative)) continue;
    cycles.set(representative, members.map(id => roadmapLabel(entities.get(id))));
  }

  cache.set(model, cycles);
  return cycles;
}

export function roadmapPrecedenceCycle(model, subject) {
  const members = cyclesByRepresentative(model).get(subject.id);
  if (!members) return { ok: true };
  return {
    ok: false,
    context: {
      path: roadmapField(subject, prerequisiteField(subject)),
      members: members.join(', '),
    },
  };
}
