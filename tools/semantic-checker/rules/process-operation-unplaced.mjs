import { activityOperations, operationLookup } from './process-occurrences.mjs';
import { processRouteInput } from './process-route-input.mjs';
import { producedOperations } from './produced-operations.mjs';

const items = (value) => Array.isArray(value) ? value : [];
const documentsByModel = new WeakMap();

// An explicit transfer is evidence of a document handoff outside the activity graph.
function transferredDocuments(model) {
  let ids = documentsByModel.get(model);
  if (!ids) {
    const contracts = new Set((model.entities ?? []).filter(({ type }) => type === 'Contract').map(({ id }) => id));
    ids = new Set((model.relations ?? []).filter((relation) =>
      relation.type === 'contract_writes' && contracts.has(relation.source ?? relation.source_entity_id))
      .map((relation) => relation.target ?? relation.target_entity_id));
    documentsByModel.set(model, ids);
  }
  return ids;
}

/** The builder derives the published classification from cross-boundary evidence. */
export function leavesLocalProcess(model, operation) {
  const data = operation.data ?? {};
  if (data.kind === 'event') return data._event_reach === 'published';
  return data.kind === 'document' && transferredDocuments(model).has(operation.handle ?? operation.id);
}

export function processOperationParticipation(model, subject) {
  const data = subject.data ?? {};
  const lookup = operationLookup(model, subject);
  const lanes = items(data.lanes).filter((lane) => lane?.actor || lane?.team);
  const laneActivities = new Set(lanes.flatMap((lane) => items(lane.activities)));
  const laneOperations = new Set(lanes.flatMap((lane) => items(lane.operations).map(lookup)));
  const operations = new Set();
  const withoutLane = new Map();
  for (const activity of processRouteInput(data).activities) {
    if (activity.status !== 'resolved') continue;
    for (const { operation, path } of activityOperations(activity, lookup)) {
      operations.add(operation.handle);
      if (lanes.length === 0 || laneActivities.has(activity.id) || laneOperations.has(operation)) continue;
      if (!withoutLane.has(operation.handle)) withoutLane.set(operation.handle, { id: operation.handle, label: operation.id, path });
    }
  }

  const outside = new Map();
  for (const source of operations) {
    for (const target of producedOperations(model, source)) {
      if (operations.has(target.id) || leavesLocalProcess(model, target)) continue;
      outside.set(target.id, { id: target.id, label: target.displayId ?? target.id });
    }
  }
  return { outside: [...outside.values()], withoutLane: [...withoutLane.values()] };
}

export function processOperationUnplaced(model, subject) {
  const { outside, withoutLane } = processOperationParticipation(model, subject);
  const unplaced = outside.map(({ label }) => `no activity for produced operation ${label}`);
  unplaced.push(...withoutLane.map(({ label, path }) => `${path} places ${label} in no declared lane`));
  return unplaced.length ? { ok: false, context: { unplaced: unplaced.join('. ') } } : { ok: true };
}
