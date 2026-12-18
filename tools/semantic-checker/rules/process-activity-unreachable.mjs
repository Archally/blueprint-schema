import { processRouteInput } from './process-route-input.mjs';
import { traverseProcessRoutes } from './process-route-traversal.mjs';

/** Proved unreachable occurrences in authored order. */
export function unreachableProcessActivities(input, walk = traverseProcessRoutes(input)) {
  if (!walk.complete) return [];
  return input.activities.filter(({ id, status }) => status === 'resolved' && !walk.reached.has(id));
}

/** @type {import('@archally/semantic-checker').CustomRuleFunction} */
export function processActivityUnreachable(_model, subject) {
  const unreachable = unreachableProcessActivities(processRouteInput(subject.data ?? {}));
  if (unreachable.length === 0) return { ok: true };

  const activities = unreachable.map(({ data, id, path }) => {
    const label = typeof data.name === 'string' && data.name ? `${data.name} (${id})` : id;
    return `${path} ${label}`;
  });
  return { ok: false, context: { count: activities.length, activities: activities.join(', ') } };
}
