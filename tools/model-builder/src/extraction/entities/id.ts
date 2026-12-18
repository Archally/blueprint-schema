import { getSchemaForFile } from '../../schemaTypes.js';
import { sourceScope } from '../../sourceScope.js';

/**
 * Deterministic internal id: {domain}-{file}-{displayId}
 * Domain from doc.scope or first path segment; file = basename of filePath.
 */
export function makeInternalId(
  scope: string | undefined,
  filePath: string | undefined,
  displayId: string
): string {
  const { file, referenceScope } = sourceScope(filePath, scope);
  return `${referenceScope ?? 'default'}-${file ?? 'file'}-${displayId}`;
}

/**
 * The schema type a file's name routes to, or null for a file outside the model.
 *
 * The answer is the builder's routing table, `getSchemaForFile`; this wrapper only accepts an
 * absent path, because an entity may carry none.
 */
export function getSchemaTypeFromPath(filePath: string | undefined): string | null {
  if (!filePath) return null;
  return getSchemaForFile(filePath);
}
