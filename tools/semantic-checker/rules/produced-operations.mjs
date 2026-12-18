const indexes = new WeakMap();

/** Distinct operation targets resolved by the builder, in authored relation order. */
export function producedOperations(model, sourceId) {
  let index = indexes.get(model);
  if (!index) {
    const operations = new Map((model.entities ?? []).filter(({ type }) => type === 'Operation')
      .map((operation) => [operation.id, operation]));
    index = new Map();
    for (const relation of model.relations ?? []) {
      if (relation.type !== 'produces') continue;
      const target = operations.get(relation.target ?? relation.target_entity_id);
      if (!target) continue;
      const source = relation.source ?? relation.source_entity_id;
      const targets = index.get(source) ?? new Set();
      targets.add(target);
      index.set(source, targets);
    }
    indexes.set(model, index);
  }
  return index.get(sourceId) ?? [];
}
