import { inquiryRecipientsMissingCurrent } from '../validator/core/governance-participants.mjs';

export function inquiryPassedOnWithoutAddressee(_model, subject) {
  if (subject?.type !== 'Inquiry') return { ok: true };
  const earlier = inquiryRecipientsMissingCurrent(subject.data);
  if (earlier.length === 0) return { ok: true };
  const last = earlier.at(-1);
  const by = last.kind === 'name' ? JSON.stringify(last.identity) :
    last.name ? `${last.identity} (${JSON.stringify(last.name)})` : last.identity;
  const earlierWord = earlier.length === 1 ? by : `${by}, the last of ${earlier.length} earlier addressees`;
  return { ok: false, context: { earlier: earlierWord } };
}
