import type { Entity, Relation } from '../../model/types.js';
import { ENTITY_TYPE } from '../../model/entityTypes.js';
import { RELATION_TYPE, type RelationType } from '../../model/relationTypes.js';
import { entityDomain, resolveOrPlaceholder } from './resolver.js';
import { resolveModelRefOrPlaceholder } from './modelRef.js';

/**
 * Extract relations from UI entities:
 * - Screen and visual component → Model (uses_models[])
 * - Screen → Visual component (uses_components[])
 * - Visual component → Visual component (contains[], depends_on[], supersedes[])
 * - Screen → Goal (motivated_by[])
 * - Screen → Decision (decisions[])
 * - Screen → Test (validated_by[])
 * - Screen → Process (processes[])
 * - Action → Screen and visual component (screen and component refs)
 * - Action → Operation (triggers_operations[])
 * - Navigation → Screen (from, to)
 * - Navigation → Action (via_action)
 */
export function extractUIRelations(
  entities: Entity[],
  placeholders: Map<string, Entity>
): Relation[] {
  const relations: Relation[] = [];

  for (const entity of entities) {
    const domain = entityDomain(entity);
    const data = entity.data as Record<string, unknown> | undefined;
    if (!data) continue;

    const addReference = (reference: unknown, type: RelationType, resolve = resolveOrPlaceholder) => {
      if (typeof reference !== 'string' || !reference) return;
      const targetId = resolve(reference, domain, entities, placeholders);
      relations.push({
        id: `${entity.id}--${type}--${targetId}`,
        source_entity_id: entity.id,
        target_entity_id: targetId,
        type,
      });
    };

    const addReferences = (references: unknown, type: RelationType, resolve = resolveOrPlaceholder) => {
      if (!Array.isArray(references)) return;
      for (const reference of references) {
        addReference(reference, type, resolve);
      }
    };

    if (entity.type === ENTITY_TYPE.VisualComponent) {
      addReferences(data.contains, RELATION_TYPE.VisualComponentContains);
      addReferences(data.depends_on, RELATION_TYPE.VisualComponentDependsOn);
      addReferences(data.supersedes, RELATION_TYPE.VisualComponentSupersedes);
      addReferences(data.uses_models, RELATION_TYPE.VisualComponentUsesModel, resolveModelRefOrPlaceholder);
    }

    if (entity.type === ENTITY_TYPE.Screen) {
      addReferences(data.uses_models, RELATION_TYPE.ScreenUsesModel, resolveModelRefOrPlaceholder);
      addReferences(data.uses_components, RELATION_TYPE.ScreenUsesComponent);

      // Screen → Goal (motivated_by[])
      const goals = data.motivated_by as string[] | undefined;
      if (Array.isArray(goals)) {
        for (const ref of goals) {
          if (typeof ref !== 'string' || !ref) continue;
          const targetId = resolveOrPlaceholder(ref, domain, entities, placeholders);
          relations.push({
            id: `${entity.id}--${RELATION_TYPE.ScreenMotivatedBy}--${targetId}`,
            source_entity_id: entity.id,
            target_entity_id: targetId,
            type: RELATION_TYPE.ScreenMotivatedBy,
          });
        }
      }

      // Screen → Decision (decisions[])
      const decisions = data.decisions as string[] | undefined;
      if (Array.isArray(decisions)) {
        for (const ref of decisions) {
          if (typeof ref !== 'string' || !ref) continue;
          const targetId = resolveOrPlaceholder(ref, domain, entities, placeholders);
          relations.push({
            id: `${entity.id}--${RELATION_TYPE.ScreenDecision}--${targetId}`,
            source_entity_id: entity.id,
            target_entity_id: targetId,
            type: RELATION_TYPE.ScreenDecision,
          });
        }
      }

      // Screen → Test (validated_by[])
      const tests = data.validated_by as string[] | undefined;
      if (Array.isArray(tests)) {
        for (const ref of tests) {
          if (typeof ref !== 'string' || !ref) continue;
          const targetId = resolveOrPlaceholder(ref, domain, entities, placeholders);
          relations.push({
            id: `${entity.id}--${RELATION_TYPE.ScreenValidatedBy}--${targetId}`,
            source_entity_id: entity.id,
            target_entity_id: targetId,
            type: RELATION_TYPE.ScreenValidatedBy,
          });
        }
      }

      // Screen → Process (processes[])
      const processes = data.processes as string[] | undefined;
      if (Array.isArray(processes)) {
        for (const ref of processes) {
          if (typeof ref !== 'string' || !ref) continue;
          const targetId = resolveOrPlaceholder(ref, domain, entities, placeholders);
          relations.push({
            id: `${entity.id}--${RELATION_TYPE.ScreenProcess}--${targetId}`,
            source_entity_id: entity.id,
            target_entity_id: targetId,
            type: RELATION_TYPE.ScreenProcess,
          });
        }
      }
    }

    if (entity.type === ENTITY_TYPE.UIAction) {
      // Action → Screen (screen ref)
      const screenRef = data.screen as string | undefined;
      if (typeof screenRef === 'string' && screenRef) {
        const targetId = resolveOrPlaceholder(screenRef, domain, entities, placeholders);
        relations.push({
          id: `${entity.id}--${RELATION_TYPE.ActionOnScreen}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type: RELATION_TYPE.ActionOnScreen,
        });
      }

      addReference(data.component, RELATION_TYPE.ActionInComponent);

      // Action → Operation (triggers_operations[])
      const ops = data.triggers_operations as string[] | undefined;
      if (Array.isArray(ops)) {
        for (const ref of ops) {
          if (typeof ref !== 'string' || !ref) continue;
          const targetId = resolveOrPlaceholder(ref, domain, entities, placeholders);
          relations.push({
            id: `${entity.id}--${RELATION_TYPE.ActionTriggersOperation}--${targetId}`,
            source_entity_id: entity.id,
            target_entity_id: targetId,
            type: RELATION_TYPE.ActionTriggersOperation,
          });
        }
      }
    }

    if (entity.type === ENTITY_TYPE.UINavigation) {
      // Navigation → Screen (from)
      const fromRef = data.from as string | undefined;
      if (typeof fromRef === 'string' && fromRef) {
        const targetId = resolveOrPlaceholder(fromRef, domain, entities, placeholders);
        relations.push({
          id: `${entity.id}--${RELATION_TYPE.NavFrom}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type: RELATION_TYPE.NavFrom,
        });
      }

      // Navigation → Screen (to)
      const toRef = data.to as string | undefined;
      if (typeof toRef === 'string' && toRef) {
        const targetId = resolveOrPlaceholder(toRef, domain, entities, placeholders);
        relations.push({
          id: `${entity.id}--${RELATION_TYPE.NavTo}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type: RELATION_TYPE.NavTo,
        });
      }

      // Navigation → Action (via_action). Distinct from ActionOnScreen / ActionTriggersOperation:
      // those start at the action; this starts at the navigation and names what causes from→to.
      const viaAction = data.via_action as string | undefined;
      if (typeof viaAction === 'string' && viaAction) {
        const targetId = resolveOrPlaceholder(viaAction, domain, entities, placeholders);
        relations.push({
          id: `${entity.id}--${RELATION_TYPE.NavViaAction}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type: RELATION_TYPE.NavViaAction,
        });
      }
    }
  }

  return relations;
}
