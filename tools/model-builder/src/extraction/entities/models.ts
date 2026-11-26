import type { Entity } from '../../model/types.js';
import { ENTITY_TYPE } from '../../model/entityTypes.js';
import { SCHEMA_TYPE_TO_LAYER } from '../../model/entityTypes.js';
import type { ParsedBlueprintDocument } from '../../model/types.js';
import { makeInternalId } from './id.js';

const LAYER = SCHEMA_TYPE_TO_LAYER['models']!;

/**
 * Model categories within a models document.
 * - schema: concept models (components.schemas)
 * - x-field: partial/contract-specific field types (components.x-field)
 * - x-parameter: reusable parameter definitions (components.x-parameter)
 * - header: reusable HTTP response header components (components.headers)
 * - messageTrait: reusable AsyncAPI message traits (components.messageTraits)
 */
type ModelCategory = 'schema' | 'x-field' | 'x-parameter' | 'header' | 'messageTrait';

const COMPONENT_SECTIONS: Array<{ key: string; category: ModelCategory }> = [
  { key: 'schemas', category: 'schema' },
  { key: 'x-field', category: 'x-field' },
  { key: 'x-parameter', category: 'x-parameter' },
  { key: 'headers', category: 'header' },
  { key: 'messageTraits', category: 'messageTrait' },
];

function resolveDocumentScope(document: ParsedBlueprintDocument): string | undefined {
  if (typeof document.scope === 'string' && document.scope.trim().length > 0) {
    return document.scope.trim();
  }
  const rawScope = document.data?.scope;
  if (typeof rawScope === 'string' && rawScope.trim().length > 0) {
    return rawScope.trim();
  }
  return undefined;
}

/**
 * Extract model entities from one models document.
 *
 * Schema shape:
 *   components:
 *     schemas:
 *       SchemaName: { x-model-id?, purpose?, description?, represents?, ... }
 *     x-field:
 *       FieldName: { type, format?, description?, ... }
 *     x-parameter:
 *       ParamName: { name, in, schema?, description?, ... }
 *     headers:
 *       HeaderName: { x-model-id, schema, description?, required?, deprecated?, example? }
 *     messageTraits:
 *       TraitName: { x-model-id?, headers?, description?, correlationId?, contentType?, ... }
 *
 * Uses x-model-id (MDL###) as displayId when present, component key name as fallback.
 * Stores _modelCategory ('schema' | 'x-field' | 'x-parameter' | 'header' | 'messageTrait') on entity data.
 */
export function extractModels(doc: ParsedBlueprintDocument): Entity[] {
  const entities: Entity[] = [];
  const data = doc.data ?? {};
  const components = data.components as Record<string, unknown> | undefined;
  if (!components || typeof components !== 'object' || Array.isArray(components)) {
    return entities;
  }

  const scope = resolveDocumentScope(doc);

  for (const { key, category } of COMPONENT_SECTIONS) {
    const section = components[key] as Record<string, unknown> | undefined;
    if (!section || typeof section !== 'object' || Array.isArray(section)) {
      continue;
    }

    const carriesScope = (category === 'header' || category === 'messageTrait') && scope !== undefined;

    for (const [schemaName, schema] of Object.entries(section)) {
      if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
        continue;
      }
      const item = schema as Record<string, unknown>;
      const rawModelId = item['x-model-id'];
      const modelId = typeof rawModelId === 'string' && rawModelId.trim().length > 0
        ? rawModelId.trim()
        : undefined;
      const displayId = modelId ?? schemaName;
      const id = makeInternalId(doc.scope, doc.filePath, displayId);
      const description = item.description != null ? String(item.description) : undefined;
      const purpose = item.purpose != null ? String(item.purpose) : undefined;
      const entityData: Record<string, unknown> = {
        ...item,
        _schemaName: schemaName,
        _modelCategory: category,
      };
      if (carriesScope) {
        entityData._scope = scope;
      }

      entities.push({
        id,
        displayId,
        type: ENTITY_TYPE.Models,
        layer: LAYER,
        fileOrigin: doc.filePath,
        summary: description ?? purpose,
        term: schemaName,
        description,
        data: entityData,
      });
    }
  }

  return entities;
}
