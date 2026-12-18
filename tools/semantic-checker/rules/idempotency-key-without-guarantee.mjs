export function idempotencyKeyWithoutGuarantee(_model, subject) {
  const { idempotent, idempotency_key: key } = subject.data ?? {};
  if (typeof key !== 'string' || !key.trim() || idempotent === true) return { ok: true };
  const advice = idempotent === false
    ? 'idempotent is false. Remove the key or correct the guarantee.'
    : 'idempotent is unstated. Clarify whether the operation guarantees idempotency.';
  return { ok: false, context: { advice } };
}
