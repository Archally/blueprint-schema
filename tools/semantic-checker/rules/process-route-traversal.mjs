/** Walk all resolved routes. Incomplete reachable edges or starts leave absence uncertain. */
export function traverseProcessRoutes(input, { stopAt } = {}) {
  const activities = new Map(input.activities.filter(({ status }) => status === 'resolved')
    .map((activity) => [activity.id, activity]));
  const reached = new Set(input.starts.flatMap(({ target }) => target ? [target.id] : []));
  let complete = reached.size > 0 && input.starts.every(({ status }) => status === 'resolved');

  // Set iteration visits ids added during the walk, and visits each id only once even in a cycle.
  for (const id of reached) {
    // When testing convergence after a split, revisiting it does not enter a different branch.
    if (id === stopAt) continue;
    for (const { target } of activities.get(id).successors) {
      if (target) reached.add(target.id);
      else complete = false;
    }
  }

  const reachedEnds = new Set(input.ends.filter(({ attachments }) =>
    attachments.some(({ source }) => source && reached.has(source.id)))
    .map(({ path }) => path));
  return { reached, reachedEnds, complete };
}
