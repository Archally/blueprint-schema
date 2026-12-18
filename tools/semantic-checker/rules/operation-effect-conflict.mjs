import { indexDeclarations, resolveReference } from '../validator/core/ref-resolve.mjs';

const nonblank = (value) => typeof value === 'string' && value.trim().length > 0;
const materializes = (data) => Array.isArray(data.materializes)
  && data.materializes.some((entry) => nonblank(entry?.concept) && nonblank(entry?.action));
const writes = (data) => Array.isArray(data.side_effects?.writes)
  && data.side_effects.writes.some((entry) => nonblank(entry?.target));

const conceptIndexes = new WeakMap();

function businessWrites(model, data) {
  const effects = data.side_effects?.writes;
  if (!Array.isArray(effects) || effects.length === 0) return false;

  let concepts = conceptIndexes.get(model);
  if (!concepts) {
    concepts = indexDeclarations((model.entities ?? []).filter(({ type }) => type === 'Concept')
      .map((entity) => ({ id: entity.data?.id ?? entity.displayId, handle: entity.id })));
    conceptIndexes.set(model, concepts);
  }
  return effects.some((entry) => nonblank(entry?.target)
    && resolveReference(concepts, entry.target).status === 'resolved');
}

export function operationEffectConflict(model, subject) {
  const data = subject.data ?? {};
  const pure = data.traits?.pure === true;
  const query = data.kind === 'query';
  if (!pure && !query) return { ok: true };

  const fields = [];
  if (materializes(data)) fields.push('materializes');
  // Untyped targets may describe instrumentation. A resolved concept establishes a
  // business write. Purity rules out all explicitly declared writes.
  if (pure ? writes(data) : businessWrites(model, data)) fields.push('side_effects.writes');
  if (fields.length === 0) return { ok: true };
  return { ok: false, context: { intent: pure ? 'a pure operation' : 'a query', fields: fields.join(', ') } };
}
