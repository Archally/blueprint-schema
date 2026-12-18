import { isAfter, roadmapEndpoints, roadmapField } from './roadmap-endpoints.mjs';
import { prerequisiteField, roadmapLabel, roadmapRelations } from './roadmap-relations.mjs';

export function roadmapPrerequisiteOverlap(model, subject) {
  const { start } = roadmapEndpoints(subject);
  if (start.position === null) return { ok: true };

  const { entities, prerequisites } = roadmapRelations(model);
  const late = [];
  for (const id of prerequisites.get(subject.id) ?? []) {
    const prerequisite = entities.get(id);
    const { end } = roadmapEndpoints(prerequisite);
    if (isAfter(end, start)) late.push(roadmapLabel(prerequisite));
  }
  if (late.length === 0) return { ok: true };
  return {
    ok: false,
    context: {
      path: roadmapField(subject, prerequisiteField(subject)),
      start: start.field,
      prerequisites: late.sort().join(', '),
    },
  };
}
