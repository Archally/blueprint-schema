import { processRouteInput } from './process-route-input.mjs';

export function unresolvedProcessEndSources({ ends }) {
  return ends.flatMap(({ data, attachments }) => attachments
    .filter(({ origin, status }) => origin === 'stated' && (status === 'unresolved' || status === 'ambiguous'))
    .map(({ path, reference, status }) => ({ path, reference, status, name: data.name })));
}

/** @type {import('@archally/semantic-checker').CustomRuleFunction} */
export function processEndSourceUnresolved(_model, subject) {
  const sources = unresolvedProcessEndSources(processRouteInput(subject.data ?? {}))
    .map(({ path, reference, status, name }) => `${path} ${name ?? '(unnamed end)'}: ${reference} (${status})`);
  return sources.length ? { ok: false, context: { sources: sources.join(', ') } } : { ok: true };
}
