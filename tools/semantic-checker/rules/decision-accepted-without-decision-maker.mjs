import { acceptedDecisionNeedsMaker } from '../validator/core/governance-participants.mjs';

export function decisionAcceptedWithoutDecisionMaker(_model, subject) {
  const { status, participants } = subject.data ?? {};
  return { ok: !acceptedDecisionNeedsMaker(status, participants) };
}
