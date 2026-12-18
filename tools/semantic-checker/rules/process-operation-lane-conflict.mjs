import { processRouteInput } from './process-route-input.mjs';
import { activityOperations, operationLookup } from './process-occurrences.mjs';

const items = (value) => Array.isArray(value) ? value : [];

/** Authored operation assignments, independent of lane placement in a drawing. */
export function processOperationLaneConflicts(model, subject) {
  const lanes = items(subject.data?.lanes);
  if (lanes.length < 2) return [];
  const lookup = operationLookup(model, subject);
  const claims = new Map();
  const activityLanes = new Map();
  lanes.forEach((lane, index) => {
    if (!lane?.actor && !lane?.team) return;
    for (const id of new Set(items(lane.activities))) {
      const placements = activityLanes.get(id) ?? [];
      placements.push(index);
      activityLanes.set(id, placements);
    }
    items(lane.operations).forEach((reference, position) => {
      const operation = lookup(reference);
      if (!operation) return;
      const byLane = claims.get(operation) ?? new Map();
      if (!byLane.has(index)) byLane.set(index, `lanes[${index}].operations[${position}]`);
      claims.set(operation, byLane);
    });
  });

  const conflicts = [];
  for (const [operation, byLane] of claims) {
    if (byLane.size < 2) continue;
    conflicts.push({ operation: operation.id, assignments: [...byLane.values()] });
  }

  for (const activity of processRouteInput(subject.data).activities) {
    if (activity.status !== 'resolved') continue;
    const placements = activityLanes.get(activity.id) ?? [];
    if (placements.length !== 1) continue;
    const [activityLane] = placements;
    for (const { operation, path } of activityOperations(activity, lookup)) {
      const byLane = claims.get(operation);
      if (byLane?.size !== 1 || byLane.has(activityLane)) continue;
      const [assignment] = byLane.values();
      conflicts.push({ operation: operation.id, activity: activity.id, path, activityLane, assignment });
    }
  }

  return conflicts;
}

/** @type {import('@archally/semantic-checker').CustomRuleFunction} */
export function processOperationLaneConflict(model, subject) {
  const conflicts = processOperationLaneConflicts(model, subject);
  if (conflicts.length === 0) return { ok: true };
  const labels = conflicts.map((conflict) => {
    const { operation } = conflict;
    if (conflict.assignments) return `${operation} is assigned by ${conflict.assignments.join(' and ')}`;
    const { activity, path, activityLane, assignment } = conflict;
    return `${path} (${activity}) runs ${operation} in lanes[${activityLane}], assigned by ${assignment}`;
  });
  return { ok: false, context: { conflicts: labels.join('. ') } };
}
