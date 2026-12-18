/** @param {unknown} _model @param {{data?: Record<string, unknown> | null}} subject */
export function operationResponsesWithoutSuccess(_model, subject) {
  const data = subject.data;
  if (data?._responsesWithoutSuccess !== true) return { ok: true };
  if (Array.isArray(data.tags) && data.tags.includes('failure-only')) return { ok: true };
  return { ok: false };
}
