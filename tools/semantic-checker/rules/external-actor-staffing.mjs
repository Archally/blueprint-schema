export function externalActorStaffing(_model, subject) {
  const { type, staffed_by: team } = subject.data ?? {};
  return { ok: type !== 'external' || typeof team !== 'string' || !team.trim() };
}
