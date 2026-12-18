// @ts-check
/**
 * Reports a `to-be` element when any code or infrastructure-as-code reference
 * has a role other than `planned`, `gap`, or `documentation`, or has no role.
 */

/** The `role` value that marks a reference as the place an element is to be built. */
export const PLANNED_ROLE = 'planned';

/** @type {ReadonlySet<unknown>} */
const NON_IMPLEMENTATION_ROLES = new Set([PLANNED_ROLE, 'gap', 'documentation']);

/** @param {unknown} value @returns {Array<Record<string, unknown>>} */
function referencesIn(value) {
  return Array.isArray(value) ? value.filter((reference) => reference && typeof reference === 'object') : [];
}

/**
 * @type {import('@archally/semantic-checker').CustomRuleFunction}
 */
export function toBeWithCodeRefs(_model, subject) {
  const data = subject && typeof subject === 'object' && subject.data && typeof subject.data === 'object'
    ? /** @type {Record<string, unknown>} */ (subject.data)
    : {};
  const references = [...referencesIn(data.code_refs), ...referencesIn(data.iac_refs)];
  if (references.every((reference) => NON_IMPLEMENTATION_ROLES.has(reference.role))) {
    return { ok: true };
  }
  return { ok: false, context: { references: String(references.length) } };
}
