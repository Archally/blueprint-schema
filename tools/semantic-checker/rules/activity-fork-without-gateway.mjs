import { distinctSuccessorRoutes, endsBySource, processRouteInput } from './process-route-input.mjs';

/** @param {unknown} value @returns {Record<string, unknown>} */
export function recordOf(value) {
  return value && typeof value === 'object' ? /** @type {Record<string, unknown>} */ (value) : {};
}

/**
 * The distinct successor ids an activity names. Kept for the existing join diagnostic.
 *
 * @param {Record<string, unknown>} activity
 * @returns {string[]}
 */
export function successorsOf(activity) {
  /** @type {string[]} */
  let targets = [];
  if (Array.isArray(activity._next)) {
    targets = activity._next
      .filter((branch) => recordOf(branch).origin !== 'declared-order')
      .map((branch) => recordOf(branch).to)
      .filter((to) => typeof to === 'string' && to);
  } else if (Array.isArray(activity.next)) {
    targets = activity.next.map((branch) => recordOf(branch).to).filter((to) => typeof to === 'string' && to);
  } else if (Array.isArray(activity.next_activities)) {
    targets = activity.next_activities.filter((to) => typeof to === 'string' && to);
  }
  return [...new Set(targets)];
}

/** Multiple stated choices with no gateway; exact duplicate routes count once. */
export function activityForksWithoutGateway({ activities, ends }) {
  const statedEnds = endsBySource(ends, { statedOnly: true });

  const forks = [];
  for (const activity of activities) {
    if (activity.status !== 'resolved' || activity.data.gateway) continue;
    const successors = distinctSuccessorRoutes(activity.successors.filter(({ origin }) => origin === 'stated'));
    const branches = successors.map(({ target, condition }) => condition ? `${target.id} (${condition})` : target.id);
    for (const { data, path } of statedEnds.get(activity.id) ?? []) {
      branches.push(`end ${data.name} (${path})`);
    }
    if (branches.length >= 2) forks.push({ id: activity.id, branches });
  }
  return forks;
}

/** @type {import('@archally/semantic-checker').CustomRuleFunction} */
export function activityForkWithoutGateway(_model, subject) {
  const forks = activityForksWithoutGateway(processRouteInput(subject.data ?? {}));
  if (forks.length === 0) return { ok: true };

  return {
    ok: false,
    context: { count: forks.length, forks: forks.map(({ id, branches }) => `${id} -> ${branches.join(', ')}`).join('; ') },
  };
}
