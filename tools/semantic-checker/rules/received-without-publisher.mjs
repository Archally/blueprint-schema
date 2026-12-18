const cache = new WeakMap();

function index(model) {
  const cached = cache.get(model);
  if (cached) return cached;
  const contracts = new Map((model.entities ?? [])
    .filter(entity => entity.type === 'Contract')
    .map(entity => [entity.id, entity.displayId ?? entity.id]));
  const sent = new Set();
  const receivers = new Map();
  for (const { type, source, target } of model.relations ?? []) {
    if (!contracts.has(source)) continue;
    if (type === 'contract_sends') sent.add(target);
    if (type !== 'contract_receives') continue;
    const names = receivers.get(target) ?? new Set();
    names.add(contracts.get(source));
    receivers.set(target, names);
  }
  const state = { sent, receivers };
  cache.set(model, state);
  return state;
}

export function receivedWithoutPublisher(model, subject) {
  if (subject.data?.task_type === 'external') return { ok: true };
  const { sent, receivers } = index(model);
  const names = receivers.get(subject.id);
  if (!names?.size || sent.has(subject.id)) return { ok: true };

  return {
    ok: false,
    context: { receivers: [...names].sort().map(name => `"${name}"`).join(', ') },
  };
}

/** A modeled event with a sender and no receiving contract. */
export function sentEventWithoutReceiver(model, subject) {
  const { sent, receivers } = index(model);
  return { ok: subject.data?.kind !== 'event' || !sent.has(subject.id) || receivers.has(subject.id) };
}
