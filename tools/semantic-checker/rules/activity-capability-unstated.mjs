// @ts-check
/**
 * Activities of a process that state no capabilities.
 *
 * An activity states the capabilities it uses in `capabilities`. Where its list is absent or empty, a
 * capability footprint of the process stands in the capabilities that realize the activity's
 * operations and marks them derived, and an activity with no operation contributes none. This rule
 * makes that coverage gap countable. It reports every such activity, whether or not its operations
 * reach a capability, because a derived capability is a guess about what the activity uses and a
 * stated one is the model's answer.
 *
 * The list is read on the v2.8 line only. The rule reads the model builder's end attachments
 * (`_ends`), which the builder derives on that line only and for every process that lists
 * activities, so on an older line, and on a process with no activities, the rule is silent.
 *
 * One finding per process, naming each activity that states none, because the engine emits one
 * issue per subject and an activity is not an entity of the graph.
 */

/** @param {unknown} value @returns {Record<string, unknown>} */
function recordOf(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? /** @type {Record<string, unknown>} */ (value) : {};
}

/**
 * @type {import('@archally/semantic-checker').CustomRuleFunction}
 */
export function activityCapabilityUnstated(_model, subject) {
  const data = recordOf(recordOf(subject).data);
  if (!Array.isArray(data._ends)) {
    return { ok: true };
  }
  const activities = (Array.isArray(data.activities) ? data.activities : [])
    .map(recordOf)
    .filter((activity) => typeof activity.id === 'string' && activity.id.length > 0);
  const unstated = activities
    .filter((activity) => !Array.isArray(activity.capabilities) || activity.capabilities.length === 0)
    .map((activity) => String(activity.id));
  if (unstated.length === 0) {
    return { ok: true };
  }
  return {
    ok: false,
    context: { count: String(unstated.length), total: String(activities.length), activities: unstated.join(', ') },
  };
}
