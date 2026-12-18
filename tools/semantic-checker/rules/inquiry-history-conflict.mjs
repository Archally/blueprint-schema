import { readInquiryAddressee } from '../validator/core/governance-participants.mjs';

function knownDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const time = Date.parse(value);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) return undefined;
  return value;
}

export function inquiryHistoryConflict(_model, subject) {
  const { asked_of, previously_asked_of } = subject.data ?? {};
  if (!Array.isArray(previously_asked_of)) return { ok: true };
  const current = readInquiryAddressee(asked_of);
  const conflicts = [];
  let latest;
  for (const [index, entry] of previously_asked_of.entries()) {
    const earlier = readInquiryAddressee(entry?.asked_of);
    if (current && earlier?.kind === current.kind && earlier.identity === current.identity) {
      conflicts.push(`previously_asked_of[${index}].asked_of repeats the current asked_of (${current.identity})`);
    }
    const date = knownDate(entry?.date);
    if (!date) continue;
    if (latest && date < latest.date) {
      conflicts.push(`previously_asked_of[${index}].date (${date}) precedes previously_asked_of[${latest.index}].date (${latest.date})`);
    } else if (!latest || date > latest.date) {
      latest = { date, index };
    }
  }
  if (conflicts.length === 0) return { ok: true };
  return { ok: false, context: { conflicts: conflicts.join('; ') } };
}
