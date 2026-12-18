export function parallelismStatusDisagrees(_model, subject) {
  const { _dynamics_family: family, implemented, implementation } = subject.data ?? {};
  if (family !== 'parallelism' || typeof implemented !== 'boolean') return { ok: true };

  const statusClaim = { 'as-is': true, wip: false, 'to-be': false }[implementation];
  if (typeof statusClaim !== 'boolean' || implemented === statusClaim) return { ok: true };
  return { ok: false, context: { implemented: String(implemented), implementation } };
}
