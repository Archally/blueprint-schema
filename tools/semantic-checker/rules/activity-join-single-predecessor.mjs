import { recordOf, successorsOf } from './activity-fork-without-gateway.mjs';

/** @type {import('@archally/semantic-checker').CustomRuleFunction} */
export function activityJoinSinglePredecessor(_model, subject) {
  const entries = recordOf(recordOf(subject).data).activities;
  if (!Array.isArray(entries)) return { ok: true };

  const activities = entries.map(recordOf);
  const predecessors = new Map();
  for (const activity of activities) {
    if (typeof activity.id !== 'string' || !activity.id) continue;
    for (const target of successorsOf(activity)) {
      const sources = predecessors.get(target) ?? new Set();
      sources.add(activity.id);
      predecessors.set(target, sources);
    }
  }

  const joins = [];
  for (const activity of activities) {
    const mode = recordOf(activity.join).mode;
    if (typeof mode !== 'string' || !mode) continue;
    const sources = [...(predecessors.get(activity.id) ?? [])];
    if (sources.length >= 2) continue;
    const id = activity.id || activity.name || '?';
    const incoming = sources.length ? sources.join(', ') : 'no predecessor';
    joins.push(`${id} (${mode}) <- ${incoming}`);
  }
  if (joins.length === 0) return { ok: true };
  return { ok: false, context: { count: joins.length, joins: joins.join(', ') } };
}
