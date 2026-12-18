import { isAfter, roadmapEndpoints, roadmapField } from './roadmap-endpoints.mjs';
import { roadmapLabel, roadmapRelations } from './roadmap-relations.mjs';

export function workItemAfterMilestone(model, subject) {
  const { end } = roadmapEndpoints(subject);
  if (end.position === null) return { ok: true };

  const { entities, releases } = roadmapRelations(model);
  const lateFor = [];
  for (const id of releases.get(subject.id) ?? []) {
    const milestone = entities.get(id);
    if (isAfter(end, roadmapEndpoints(milestone).end)) lateFor.push(roadmapLabel(milestone));
  }
  if (lateFor.length === 0) return { ok: true };
  return {
    ok: false,
    context: {
      path: roadmapField(subject, end.field),
      releasePath: roadmapField(subject, 'milestone'),
      milestones: lateFor.sort().join(', '),
    },
  };
}
