const INQUIRY_STATUSES = new Set(['open', 'investigating', 'resolved', 'closed', 'deferred']);
const SETTLED_INQUIRY_STATUSES = new Set(['resolved', 'closed']);

/** @param {unknown} value @returns {value is string} */
const nonblank = (value) => typeof value === 'string' && value.trim().length > 0;

/** @param {unknown} value @returns {Record<string, unknown> | undefined} */
function record(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return /** @type {Record<string, unknown>} */ (value);
}

/** @param {unknown} status @param {unknown} resolved */
export function inquiryResolutionDisagrees(status, resolved) {
  return typeof status === 'string' && typeof resolved === 'boolean' && INQUIRY_STATUSES.has(status) &&
    resolved !== SETTLED_INQUIRY_STATUSES.has(status);
}

/** Explicit status takes precedence. Boolean-only inquiries can carry legacy settled state.
 * @param {unknown} status @param {unknown} resolved
 */
export function inquiryIsSettled(status, resolved) {
  return typeof status === 'string'
    ? SETTLED_INQUIRY_STATUSES.has(status)
    : status === undefined && resolved === true;
}

/** @param {unknown} value @returns {{ kind: 'actor' | 'team' | 'name', identity: string, name?: string } | undefined} */
export function readInquiryAddressee(value) {
  const stated = record(value);
  if (!stated) return undefined;
  const { actor, team, name } = stated;
  if (nonblank(actor) && nonblank(team)) return undefined;
  if (nonblank(actor)) return { kind: 'actor', identity: actor, ...(nonblank(name) ? { name } : {}) };
  if (nonblank(team)) return { kind: 'team', identity: team, ...(nonblank(name) ? { name } : {}) };
  if (nonblank(name)) return { kind: 'name', identity: name };
  return undefined;
}

/** @param {unknown} status @param {unknown} participants */
export function acceptedDecisionNeedsMaker(status, participants) {
  if (status !== 'accepted') return false;
  const makers = record(participants)?.decision_makers;
  return !Array.isArray(makers) || !makers.some(nonblank);
}

/** Recipients establishing a handoff gap, in source order. A recipient need only be named here.
 * Reference validity has its own check.
 * @param {unknown} value
 */
export function inquiryRecipientsMissingCurrent(value) {
  const inquiry = record(value);
  if (!inquiry || inquiryIsSettled(inquiry.status, inquiry.resolved) || readInquiryAddressee(inquiry.asked_of)) return [];
  if (!Array.isArray(inquiry.previously_asked_of)) return [];
  return inquiry.previously_asked_of
    .map((entry) => readInquiryAddressee(record(entry)?.asked_of))
    .filter((recipient) => recipient !== undefined);
}
