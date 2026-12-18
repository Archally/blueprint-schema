import { effectiveDecisionSuccessors } from './decision-replacement-effectiveness.mjs';

const LIVE = new Set(['open', 'proposed', 'rfc', 'accepted', 'landed']);

export function supersededDecisionStillLive(model, subject) {
  const status = subject.data?.status;
  if (!LIVE.has(status)) return { ok: true };
  const successors = effectiveDecisionSuccessors(model, subject.id);
  if (!successors) return { ok: true };
  return { ok: false, context: { status, successors: [...successors].sort().join(', ') } };
}
