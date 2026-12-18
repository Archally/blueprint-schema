import { inquiryResolutionDisagrees } from '../validator/core/governance-participants.mjs';

export function checkInquiryResolution(_model, subject) {
  const { status, resolved } = subject.data ?? {};
  if (!inquiryResolutionDisagrees(status, resolved)) return { ok: true };
  return { ok: false, context: { status, resolved: String(resolved) } };
}
