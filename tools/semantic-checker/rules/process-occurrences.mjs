import { createOccurrenceResolver } from '../validator/core/activity-occurrences.mjs';

const cache = new WeakMap();

function location(entity) {
  const file = (entity.fileOrigin ?? entity.file)?.replaceAll('\\', '/');
  const data = entity.data ?? {};
  const scope = data._occurrence_scope ?? data._scope ?? (file?.includes('/') ? file.split('/')[0] : data.scope);
  return { file, scope };
}

/**
 * Resolve against the source occurrence's file and scope and retain ambiguity for captures.
 * @returns {(ref: unknown) =>
 *   { status: 'resolved', declaration: { handle: string } }
 *   | { status: 'missing' | 'ambiguous', declaration?: undefined }}
 */
export function occurrenceResolution(model, subject, kind) {
  let resolver = cache.get(model);
  if (!resolver) {
    const declarations = (model.entities ?? []).filter(({ type }) => type === 'Operation' || type === 'Process')
      .map((entity) => ({
        ...location(entity), kind: entity.type, id: entity.data?.id ?? entity.displayId,
        handle: entity.id, key: entity.data?._operation_key, data: entity.data,
      }));
    resolver = createOccurrenceResolver(declarations);
    cache.set(model, resolver);
  }
  const context = location(subject);
  return (ref) => resolver.lookup(kind, ref, context);
}

export function occurrenceLookup(model, subject, kind) {
  const resolve = occurrenceResolution(model, subject, kind);
  return (ref) => resolve(ref).declaration;
}

export function operationLookup(model, subject) {
  return occurrenceLookup(model, subject, 'Operation');
}

export function activityOperations(activity, lookup) {
  const { data, path } = activity;
  const entries = [{ reference: data.entry_operation, path: `${path}.entry_operation` }];
  if (Array.isArray(data.steps)) {
    data.steps.forEach((step, index) => {
      entries.push({ reference: step?.operation_ref, path: `${path}.steps[${index}].operation_ref` });
    });
  }
  return entries.flatMap(({ reference, path }) => {
    const operation = lookup(reference);
    return operation ? [{ operation, path }] : [];
  });
}
