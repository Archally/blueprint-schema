import { processRouteInput } from './process-route-input.mjs';

/** An end with no resolved attachment is unattached, including an end with dangling sources. */
export function unattachedProcessEnds({ ends }) {
  return ends.filter(({ data, attachments }) =>
    typeof data.name === 'string' && data.name && !attachments.some(({ source }) => source));
}

/** @type {import('@archally/semantic-checker').CustomRuleFunction} */
export function processEndStateUnattached(_model, subject) {
  const data = subject.data ?? {};
  if (!Array.isArray(data._ends)) return { ok: true };

  const unattached = [];
  for (const { data: end, attachments } of unattachedProcessEnds(processRouteInput(data))) {
    const type = typeof end.type === 'string' && end.type ? end.type : 'no type';
    const named = [...new Set(attachments.map(({ reference }) => reference)
      .filter((id) => typeof id === 'string' && id))];
    unattached.push(named.length > 0
      ? `${end.name} (${type}; its from names no activity of this process: ${named.join(', ')})`
      : `${end.name} (${type})`);
  }

  if (unattached.length === 0) return { ok: true };
  return { ok: false, context: { count: unattached.length, end_states: unattached.join('; ') } };
}
