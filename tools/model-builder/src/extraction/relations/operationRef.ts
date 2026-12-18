import type { Entity } from '../../model/types.js';
import { ENTITY_TYPE } from '../../model/entityTypes.js';
import { indexOperationKeys, isDomainKeyRef } from '../../../../validator/src/core/operation-keys.mjs';
import { createPlaceholder, resolveOrPlaceholder } from './resolver.js';

export { isDomainKeyRef };

/**
 * Resolution for `operation_ref`, which is the ONE ref type in the schema with two legal shapes.
 *
 * `metamodel.schema.yaml`'s `operation_ref` is an `anyOf` of two patterns:
 *
 *   (1) ID-based    `CMD001`, `orders.CMD001`     - machine-stable, handled by `resolveRef`
 *   (2) domain:key  `orders:placeOrder`           - human-readable, handled here
 *
 * Only format 1 was ever implemented. Measured 2026-08-27 on prestashop: all 38 of its service
 * contract refs are format 2, all 38 became `Missing` placeholders, and
 * `contract-operation-missing-exchange` - a rule whose description promises "zero false positives" -
 * reported nothing on a model with 38 contract-wired operations and no `exchange` block anywhere.
 * A rule keyed on a relation cannot fire when the relation lands on a placeholder.
 *
 * ## Why this is not in `resolveRef`
 *
 * `resolveRef` serves every typed ref in the model - concepts, rules, decisions, models. Format 2 is
 * defined on `operation_ref` ALONE. Teaching the generic resolver a colon form would silently accept
 * `orders:something` wherever a `concept_ref` or `rule_ref` is expected, turning a schema violation
 * into a resolved edge. The narrower home is the point of the file.
 *
 * ## Why this does not derive the key from `name`
 *
 * The generator derives it (`viewer/generator/v2.6/src/utils/operation-key.ts`) because its
 * `ResolvedOperation` is built from a different shape and has no key to carry. This side does: the
 * builder parses the operations map and the key IS the second half of the ref. It used to be dropped
 * whenever `op.id` was present; `entities/domain.ts` now keeps it as `_operation_key`.
 *
 * That distinction is load-bearing. The generator's own header records FOUR independent
 * implementations of the name-to-key derivation, THREE of them wrong in the same way, and 25 sequence
 * diagrams drawn with a single lifeline as the result. A fifth copy here would repeat it. Retaining a
 * parsed value cannot drift from itself.
 */

/**
 * Index Operation entities by every `<domain>:<key>` that may legally address them.
 *
 * The declared scope wins over the folder. The historical folder alias remains available where it
 * does not collide with a canonical key. Ambiguous keys within either tier map to `null`.
 */
export function buildOperationKeyIndex(entities: Entity[]): Map<string, string | null> {
  const { effective } = indexOperationKeys(entities.flatMap(entity => {
    const key = entity.data?._operation_key;
    if (entity.type !== ENTITY_TYPE.Operation || typeof key !== 'string') return [];
    return [{ file: entity.fileOrigin, scope: entity.data?._scope, key, declaration: entity.id }];
  }));
  const index = new Map<string, string | null>();
  for (const [alias, declarations] of effective) {
    index.set(alias, declarations.length === 1 ? declarations[0]! : null);
  }
  return index;
}

/**
 * Resolve an `operation_ref` in either documented format, falling back to a shared placeholder.
 *
 * Format 2 is tried first and only when the string is actually written that way, so a model using
 * format 1 throughout takes exactly the path it took before this existed.
 */
export function resolveOperationRefOrPlaceholder(
  ref: string,
  sourceDomain: string,
  allEntities: Entity[],
  placeholders: Map<string, Entity>,
  keyIndex: Map<string, string | null>,
): string {
  if (isDomainKeyRef(ref)) {
    const resolved = keyIndex.get(ref);
    if (resolved) return resolved;
    const placeholder = createPlaceholder(ref);
    if (!placeholders.has(placeholder.id)) placeholders.set(placeholder.id, placeholder);
    return placeholder.id;
  }
  return resolveOrPlaceholder(ref, sourceDomain, allEntities, placeholders);
}
