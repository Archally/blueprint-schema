/**
 * Apply property-level migration changes: set, unset, rename, append, remove-item.
 */
import type { BlueprintModel, Entity } from '../../model/types.js';
import { ENTITY_TYPE } from '../../model/entityTypes.js';
import { extractCapability } from '../../extraction/entities/capability.js';
import { MigrationError } from '../migrationError.js';
import { findEntityByRef } from '../migrationApplyUtils.js';
import { applyPropertyChange } from '../replayKernel.js';

function syncEntityTopLevelFields(entity: Entity, property: string, value: unknown): void {
  if (property === 'description' || property === 'definition') {
    entity.description = value != null ? String(value) : undefined;
  } else if (property === 'term' || property === 'name') {
    entity.term = value != null ? String(value) : undefined;
  } else if (property === 'summary') {
    entity.summary = value != null ? String(value) : undefined;
  }
}

function appendCapabilityChild(
  model: BlueprintModel,
  parent: Entity,
  change: Record<string, unknown>,
  migrationFilePath: string | undefined,
): void {
  const child = structuredClone(change.value);
  const children = extractCapability({ filePath: migrationFilePath, data: { capabilities: [child] } });
  if (children.length === 0) {
    throw new MigrationError(`Property append: ${parent.displayId}.children requires a capability with an id`);
  }
  const declaredIds = new Set(model.entities
    .filter(entity => entity.type === ENTITY_TYPE.Capability)
    .map(entity => entity.displayId));
  for (const entity of children) {
    if (declaredIds.has(entity.displayId)) {
      throw new MigrationError(`Property append: capability ${entity.displayId} is already declared`);
    }
    declaredIds.add(entity.displayId);
  }
  applyPropertyChange(parent.data ??= {}, { ...change, value: child });
  model.entities.push(...children);
}

export function applyPropertyChanges(
  model: BlueprintModel,
  changes: Record<string, unknown>[],
  migrationFilePath?: string,
): void {
  for (const change of changes) {
    const kind = String(change.kind ?? '');
    const target = String(change.target ?? '');
    const entity = findEntityByRef(target, model.entities);
    if (!entity) {
      throw new MigrationError(`Property ${kind}: target not found: ${target}`);
    }
    if (kind === 'append' && change.property === 'children' && entity.type !== ENTITY_TYPE.WorkItem) {
      if (entity.type !== ENTITY_TYPE.Capability || entity.data?.kind === 'feature') {
        throw new MigrationError(`Property append: ${entity.displayId} cannot hold children`);
      }
      appendCapabilityChild(model, entity, change, migrationFilePath);
      continue;
    }
    if (!entity.data) {
      entity.data = {};
    }
    applyPropertyChange(entity.data, change, (property, value) => syncEntityTopLevelFields(entity, property, value));
  }
}
