import { producedOperations } from './produced-operations.mjs';

export function producesTargetKind(model, subject) {
  if (subject.data?.kind !== 'command') return { ok: true };
  const unexpected = [];
  for (const target of producedOperations(model, subject.id)) {
    const kind = target.data?.kind;
    if (!kind || kind === 'event' || kind === 'document') continue;
    unexpected.push(`${target.displayId ?? target.id} (${kind})`);
  }
  return unexpected.length ? { ok: false, context: { targets: unexpected.join(', ') } } : { ok: true };
}
