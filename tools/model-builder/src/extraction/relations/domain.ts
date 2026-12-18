import type { Entity, Relation } from '../../model/types.js';
import { ENTITY_TYPE } from '../../model/entityTypes.js';
import { RELATION_TYPE } from '../../model/relationTypes.js';
import { buildOperationKeyIndex, isDomainKeyRef, resolveOperationRefOrPlaceholder } from './operationRef.js';
import { entityDomain, resolveOrPlaceholder, resolveRef } from './resolver.js';

/**
 * Extract relations from domain-layer operation and error entities:
 * - Operation.governed_by[] → governed_by (operation → rule)
 * - Operation.preconditions[] → preconditions (operation → rule)
 * - Operation.postconditions[] → postconditions (operation → rule)
 * - Operation.requires[] → requires (operation → operation)
 * - Operation.produces.operations[] → produces (command → event)
 * - Operation.reacts_to[].operation → reacts_to (operation → triggering operation)
 * - Operation.translates[] → translates (integration event → domain event it publishes)
 * - Operation.supersedes[] -> operation_supersedes (successor -> replaced operation in this state)
 * - Operation.initiated_by[] → initiated_by (operation → actor)
 * - Operation.materializes[].concept → materializes (operation → concept)
 * - Operation.responses[].error → raises_error (operation → error)
 * - Error.related_rules[] → error_related_rule (error → rule)
 */
export function extractDomainRelations(
  entities: Entity[],
  placeholders: Map<string, Entity>
): Relation[] {
  const relations: Relation[] = [];
  const operationKeyIndex = buildOperationKeyIndex(entities);
  const operationsById = new Map(entities.filter((entity) => entity.type === ENTITY_TYPE.Operation)
    .map((entity) => [entity.id, entity]));

  for (const entity of entities) {
    if (entity.type === ENTITY_TYPE.Error) {
      relations.push(...extractErrorRelations(entity, entities, placeholders));
      continue;
    }
    if (entity.type !== ENTITY_TYPE.Operation) continue;

    const domain = entityDomain(entity);
    const data = entity.data as Record<string, unknown> | undefined;
    if (!data) continue;

    // governed_by[]: { rule: ref, description? }
    const governedBy = data.governed_by as Array<Record<string, unknown>> | undefined;
    if (Array.isArray(governedBy)) {
      for (const entry of governedBy) {
        const ruleRef = entry.rule as string | undefined;
        if (!ruleRef) continue;
        const targetId = resolveOrPlaceholder(ruleRef, domain, entities, placeholders);
        relations.push({
          id: `${entity.id}--${RELATION_TYPE.GovernedBy}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type: RELATION_TYPE.GovernedBy,
          data: entry.description != null ? { description: entry.description } : undefined,
        });
      }
    }

    // preconditions[]: { rule: ref, description? }
    const preconditions = data.preconditions as Array<Record<string, unknown>> | undefined;
    if (Array.isArray(preconditions)) {
      for (const entry of preconditions) {
        const ruleRef = entry.rule as string | undefined;
        if (!ruleRef) continue;
        const targetId = resolveOrPlaceholder(ruleRef, domain, entities, placeholders);
        relations.push({
          id: `${entity.id}--${RELATION_TYPE.Preconditions}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type: RELATION_TYPE.Preconditions,
          data: entry.description != null ? { description: entry.description } : undefined,
        });
      }
    }

    // postconditions[]: { rule: ref, description? }
    const postconditions = data.postconditions as Array<Record<string, unknown>> | undefined;
    if (Array.isArray(postconditions)) {
      for (const entry of postconditions) {
        const ruleRef = entry.rule as string | undefined;
        if (!ruleRef) continue;
        const targetId = resolveOrPlaceholder(ruleRef, domain, entities, placeholders);
        relations.push({
          id: `${entity.id}--${RELATION_TYPE.Postconditions}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type: RELATION_TYPE.Postconditions,
          data: entry.description != null ? { description: entry.description } : undefined,
        });
      }
    }

    // requires[]: plain operation ref strings
    const requires = data.requires as string[] | undefined;
    if (Array.isArray(requires)) {
      for (const ref of requires) {
        if (typeof ref !== 'string' || !ref) continue;
        const targetId = resolveOperationRefOrPlaceholder(ref, domain, entities, placeholders, operationKeyIndex);
        relations.push({
          id: `${entity.id}--${RELATION_TYPE.Requires}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type: RELATION_TYPE.Requires,
        });
      }
    }

    // produces: { operations: ref[], mode? }
    const produces = data.produces as Record<string, unknown> | undefined;
    if (produces && Array.isArray(produces.operations)) {
      for (const ref of produces.operations) {
        if (typeof ref !== 'string' || !ref) continue;
        const targetId = resolveOperationRefOrPlaceholder(ref, domain, entities, placeholders, operationKeyIndex);
        relations.push({
          id: `${entity.id}--${RELATION_TYPE.Produces}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type: RELATION_TYPE.Produces,
          data: produces.mode != null ? { mode: produces.mode } : undefined,
        });
      }
    }

    // reacts_to[]: { operation: ref, policy?, condition?, rule? }
    const reactsTo = data.reacts_to as Array<Record<string, unknown>> | undefined;
    if (Array.isArray(reactsTo)) {
      for (const entry of reactsTo) {
        const operationRef = entry.operation as string | undefined;
        if (!operationRef) continue;
        const targetId = resolveOperationRefOrPlaceholder(operationRef, domain, entities, placeholders, operationKeyIndex);
        relations.push({
          id: `${entity.id}--${RELATION_TYPE.ReactsTo}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type: RELATION_TYPE.ReactsTo,
          data: entry.policy != null ? { policy: entry.policy } : undefined,
        });
      }
    }

    // translates[]: plain operation ref strings, written on the integration event
    const translates = data.translates as string[] | undefined;
    if (Array.isArray(translates)) {
      for (const ref of translates) {
        if (typeof ref !== 'string' || !ref) continue;
        const targetId = resolveOperationRefOrPlaceholder(ref, domain, entities, placeholders, operationKeyIndex);
        relations.push({
          id: `${entity.id}--${RELATION_TYPE.Translates}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type: RELATION_TYPE.Translates,
        });
      }
    }

    // Succession may cross states, so an absent target creates neither an edge nor a placeholder.
    if (Array.isArray(data.supersedes)) {
      const seenTargets = new Set<string>();
      for (const reference of data.supersedes) {
        if (typeof reference !== 'string' || !reference) continue;
        const targetId = isDomainKeyRef(reference)
          ? operationKeyIndex.get(reference)
          : resolveRef(reference, domain, entities);
        if (!targetId || !operationsById.has(targetId) || seenTargets.has(targetId)) continue;
        seenTargets.add(targetId);
        relations.push({
          id: `${entity.id}--${RELATION_TYPE.OperationSupersedes}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type: RELATION_TYPE.OperationSupersedes,
        });
      }
    }

    // initiated_by[]: plain actor ref strings
    const initiatedBy = data.initiated_by as string[] | undefined;
    if (Array.isArray(initiatedBy)) {
      for (const ref of initiatedBy) {
        if (typeof ref !== 'string' || !ref) continue;
        const targetId = resolveOrPlaceholder(ref, domain, entities, placeholders);
        relations.push({
          id: `${entity.id}--${RELATION_TYPE.InitiatedBy}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type: RELATION_TYPE.InitiatedBy,
        });
      }
    }

    // materializes[]: { concept: ref, action, description? }
    const materializes = data.materializes as Array<Record<string, unknown>> | undefined;
    if (Array.isArray(materializes)) {
      for (const entry of materializes) {
        const conceptRef = entry.concept as string | undefined;
        if (!conceptRef) continue;
        const targetId = resolveOrPlaceholder(conceptRef, domain, entities, placeholders);
        relations.push({
          id: `${entity.id}--${RELATION_TYPE.Materializes}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type: RELATION_TYPE.Materializes,
          data: { action: entry.action, description: entry.description },
        });
      }
    }

    // responses[].error: operation can raise a catalog error (operation → error)
    const responses = data.responses as Array<Record<string, unknown>> | undefined;
    if (Array.isArray(responses)) {
      const seenErrorTargets = new Set<string>();
      for (const response of responses) {
        const errorRef = (response?.error as string | undefined) ?? undefined;
        if (!errorRef) continue;
        const targetId = resolveOrPlaceholder(errorRef, domain, entities, placeholders);
        if (seenErrorTargets.has(targetId)) continue; // dedupe multiple responses to the same error
        seenErrorTargets.add(targetId);
        relations.push({
          id: `${entity.id}--${RELATION_TYPE.RaisesError}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type: RELATION_TYPE.RaisesError,
        });
      }
    }
  }

  return relations;
}

/**
 * related_rules[]: plain rule ref strings naming the business rules that can trigger the error.
 * One relation per distinct resolved rule; an unresolvable ref gets the shared Missing placeholder,
 * as an unresolvable governed_by ref does.
 */
function extractErrorRelations(
  entity: Entity,
  entities: Entity[],
  placeholders: Map<string, Entity>
): Relation[] {
  const data = entity.data as Record<string, unknown> | undefined;
  const relatedRules = data?.related_rules;
  if (!Array.isArray(relatedRules)) return [];

  const domain = entityDomain(entity);
  const relations: Relation[] = [];
  const seenRuleTargets = new Set<string>();
  for (const ref of relatedRules) {
    if (typeof ref !== 'string' || !ref) continue;
    const targetId = resolveOrPlaceholder(ref, domain, entities, placeholders);
    if (seenRuleTargets.has(targetId)) continue; // the same rule named twice is one relation
    seenRuleTargets.add(targetId);
    relations.push({
      id: `${entity.id}--${RELATION_TYPE.ErrorRelatedRule}--${targetId}`,
      source_entity_id: entity.id,
      target_entity_id: targetId,
      type: RELATION_TYPE.ErrorRelatedRule,
    });
  }
  return relations;
}
