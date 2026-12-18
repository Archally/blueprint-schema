import { distinctSuccessorRoutes, processRouteInput } from './process-route-input.mjs';
import { traverseProcessRoutes } from './process-route-traversal.mjs';

function predecessorsById(activities) {
  const incoming = new Map();
  for (const activity of activities) {
    for (const { target } of activity.successors) {
      if (!target) continue;
      const predecessors = incoming.get(target.id) ?? [];
      predecessors.push(activity.id);
      incoming.set(target.id, predecessors);
    }
  }
  return incoming;
}

/** A sole incoming route back to the unique entry cannot deliver multiple tokens to the fork. */
function hasSingleEntry(fork, entry, incoming) {
  const visited = new Set();
  for (let id = fork; !visited.has(id);) {
    visited.add(id);
    const predecessors = incoming.get(id) ?? [];
    if (id === entry) return predecessors.length === 0;
    if (predecessors.length !== 1) return false;
    [id] = predecessors;
  }
  return false;
}

function bothLeadToJoin(left, right, incoming, terminalSources) {
  if (left.successors.length !== 1 || right.successors.length !== 1) return undefined;
  if (terminalSources.has(left.id) || terminalSources.has(right.id)) return undefined;
  const join = left.successors[0].target;
  if (!join || join.id !== right.successors[0].target?.id || join.data.join?.mode !== 'and') return undefined;
  if (join.id === left.id || join.id === right.id) return undefined;
  return incoming.get(join.id)?.length === 2 ? join : undefined;
}

/** @type {import('@archally/semantic-checker').CustomRuleFunction} */
export function processJoinUnsatisfiable(_model, subject) {
  const input = processRouteInput(subject.data ?? {});
  if (input.starts.length !== 1 || input.starts[0].status !== 'resolved') return { ok: true };

  const { reached, complete } = traverseProcessRoutes(input);
  if (!complete) return { ok: true };

  const activities = new Map(input.activities.filter(({ status }) => status === 'resolved')
    .map((activity) => [activity.id, { ...activity, successors: distinctSuccessorRoutes(activity.successors) }]));
  const incoming = predecessorsById(activities.values());
  const terminalSources = new Set(input.ends.flatMap(({ attachments }) =>
    attachments.filter(({ source }) => source).map(({ source }) => source.id)));

  const joins = [];
  for (const id of reached) {
    const fork = activities.get(id);
    if (fork.data.gateway !== 'xor' || fork.successors.length !== 2 || terminalSources.has(id)) continue;
    if (!hasSingleEntry(id, input.starts[0].target.id, incoming)) continue;

    const [left, right] = fork.successors.map(({ target }) => activities.get(target?.id));
    if (!left || !right || left.id === right.id || left.id === id || right.id === id) continue;
    if (incoming.get(left.id)?.length !== 1 || incoming.get(right.id)?.length !== 1) continue;

    const join = bothLeadToJoin(left, right, incoming, terminalSources);
    if (!join || join.id === id) continue;
    joins.push(`${join.path}.join (${join.id}) waits for ${left.id} and ${right.id} from XOR fork ${id}`);
  }
  if (joins.length === 0) return { ok: true };
  return { ok: false, context: { count: joins.length, joins: joins.join(', ') } };
}
