import { distinctSuccessorRoutes, endsBySource, processRouteInput } from './process-route-input.mjs';

/** Resolved decisions with fewer than two branches, excluding terminal and join-only nodes. */
export function gatewaysWithoutBranches({ activities, ends }) {
  const attachedEnds = endsBySource(ends);
  const gates = [];
  for (const activity of activities) {
    if (activity.status !== 'resolved' || !activity.data.gateway || activity.data.join?.mode) continue;
    if (activity.successors.some(({ status }) => status !== 'resolved')) continue;

    const successors = distinctSuccessorRoutes(activity.successors);
    const terminal = attachedEnds.get(activity.id) ?? [];
    if (successors.length === 0 && terminal.length > 0) continue;
    const total = successors.length + terminal.filter(({ attachments }) =>
      attachments.some(({ origin, source }) => origin === 'stated' && source?.id === activity.id)).length;
    if (total >= 2) continue;
    gates.push({ id: activity.id, path: `${activity.path}.gateway`, total });
  }
  return gates;
}

/** @type {import('@archally/semantic-checker').CustomRuleFunction} */
export function activityGatewayWithoutBranches(_model, subject) {
  const gates = gatewaysWithoutBranches(processRouteInput(subject.data ?? {}));
  const gateways = gates.map(({ id, path, total }) => `${path} (${id}): ${total} outgoing ${total === 1 ? 'branch' : 'branches'}`);
  return gateways.length ? { ok: false, context: { gateways: gateways.join(', ') } } : { ok: true };
}
