import { affectsOf, asRecord, strings } from './inquiry-pin-named-twice.mjs';

/**
 * A concern that names its own id in `affects.element_refs`. The model builder draws no edge
 * for this pin.
 */

/** @param {any} subject @returns {Set<string>} */
function ownIds(subject) {
  const ids = new Set();
  if (typeof subject?.displayId === 'string') ids.add(subject.displayId);
  const declared = asRecord(subject?.data)?.id;
  if (typeof declared === 'string') ids.add(declared);
  return ids;
}

/** @param {any} _model @param {any} subject */
export const inquiryPinsItself = (_model, subject) => {
  const affects = affectsOf(subject);
  if (!affects) return { ok: true };
  const own = ownIds(subject);
  if (!strings(affects.element_refs).some((id) => own.has(id))) return { ok: true };
  return { ok: false };
};
