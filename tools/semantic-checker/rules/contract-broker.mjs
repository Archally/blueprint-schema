const refKind = new Map([
  ['contract_broker', 'contract'],
  ['channel_broker', 'channel'],
]);

/** Resource handle to the contracts and channels naming it as their broker. */
const cache = new WeakMap();

function declarationsByBroker(model) {
  const cached = cache.get(model);
  if (cached) return cached;
  const byHandle = new Map((model.entities ?? []).map(entity => [entity.id, entity]));
  const index = new Map();
  for (const { type, source, target } of model.relations ?? []) {
    const kind = refKind.get(type);
    if (!kind) continue;
    const declaration = byHandle.get(source);
    if (!declaration) continue;
    const labels = index.get(target) ?? new Set();
    labels.add(`${kind} "${declaration.displayId ?? source}"`);
    index.set(target, labels);
  }
  cache.set(model, index);
  return index;
}

export function brokerRefTargetNotABroker(model, subject) {
  if (subject?.data?.kind === 'broker') return { ok: true };
  const declarations = declarationsByBroker(model).get(subject?.id);
  if (!declarations?.size) return { ok: true };

  return {
    ok: false,
    context: {
      subject: subject?.data?.id ?? subject?.displayId ?? subject?.id ?? '?',
      subject_name: subject?.data?.name ?? subject?.name ?? '',
      declarations: [...declarations].sort().join(', '),
      kind: subject?.data?.kind || '(none)',
    },
  };
}
