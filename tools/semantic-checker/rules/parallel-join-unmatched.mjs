import { distinctSuccessorRoutes, processRouteInput } from './process-route-input.mjs';
import { traverseProcessRoutes } from './process-route-traversal.mjs';

/** Convergence evidence for each resolved AND split that has at least two destinations. */
export function parallelJoinAssessments(input) {
  const joins = input.activities.filter(({ status, data }) => status === 'resolved' && data.join?.mode === 'and');
  const terminations = new Set(input.ends.filter(({ data }) => data.type === 'terminate').map(({ path }) => path));
  const forks = [];

  for (const activity of input.activities) {
    if (activity.status !== 'resolved' || activity.data.gateway !== 'and') continue;
    if (activity.successors.some(({ status }) => status !== 'resolved')) continue;
    const routes = distinctSuccessorRoutes(activity.successors);
    const targets = new Map(routes.map(({ target }) => [target.id, target]));
    if (targets.size < 2) continue;
    const branches = [...targets.values()].map((target) =>
      traverseProcessRoutes({ ...input, starts: [{ status: 'resolved', target }] }, { stopAt: activity.id }));
    const uncertain = branches.some(({ complete, reachedEnds }) =>
      !complete || [...reachedEnds].some((end) => terminations.has(end)));
    const common = joins.find(({ id }) => id !== activity.id && branches.every(({ reached }) => reached.has(id)));
    const status = uncertain ? 'uncertain' : common ? 'matched' : 'unmatched';
    forks.push({ id: activity.id, path: `${activity.path}.gateway`, targets: [...targets.keys()], status });
  }

  return forks;
}

/** @type {import('@archally/semantic-checker').CustomRuleFunction} */
export function parallelJoinUnmatched(_model, subject) {
  const forks = parallelJoinAssessments(processRouteInput(subject.data ?? {}))
    .filter(({ status }) => status === 'unmatched')
    .map(({ id, path, targets }) => `${path} (${id}): ${targets.join(' and ')}`);
  return forks.length ? { ok: false, context: { forks: forks.join(', ') } } : { ok: true };
}
