import { producedOperations } from './produced-operations.mjs';

export function productionModeTargets(model, subject) {
  if (subject.data?.produces?.mode !== 'one_of') return { ok: true };
  const count = [...producedOperations(model, subject.id)].length;
  return count < 2 ? { ok: false, context: { count: String(count) } } : { ok: true };
}
