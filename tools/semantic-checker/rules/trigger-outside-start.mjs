import { activityOperations, operationLookup } from './process-occurrences.mjs';
import { processRouteInput } from './process-route-input.mjs';

/** @type {import('@archally/semantic-checker').CustomRuleFunction} */
export function triggerOutsideStart(model, subject) {
  const { starts, activities } = processRouteInput(subject.data ?? {});
  const fallbacks = starts.filter(({ origin }) => origin === 'first-listed');
  if (fallbacks.length === 0 || !starts.every(({ target }) => target)) return { ok: true };

  const lookup = operationLookup(model, subject);
  const startIds = new Set(starts.map(({ target }) => target.id));
  const heldBy = new Map();
  for (const activity of activities) {
    if (activity.status !== 'resolved') continue;
    for (const { operation } of activityOperations(activity, lookup)) {
      const holders = heldBy.get(operation) ?? new Set();
      holders.add(activity);
      heldBy.set(operation, holders);
    }
  }

  const triggers = [];
  for (const { trigger, target } of fallbacks) {
    const operation = lookup(trigger?.operation ?? subject.data?.trigger?.operation);
    const holders = [...(heldBy.get(operation) ?? [])];
    if (holders.length === 0 || holders.some(({ id }) => startIds.has(id))) continue;
    const locations = holders.map(({ id, path }) => `${path} (${id})`).join(', ');
    triggers.push(`${operation.id} is held at ${locations}, outside start activity ${target.id}`);
  }
  return triggers.length ? { ok: false, context: { triggers: triggers.join('. ') } } : { ok: true };
}
