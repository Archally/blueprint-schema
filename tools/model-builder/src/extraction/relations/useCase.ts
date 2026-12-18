import {
  effectiveStepFacts, graphOccurrences, occurrenceWitness, scenarioRows,
  type GraphOccurrences, type ProjectedScenarioStep,
} from '../../activityOccurrences.js';
import type { Entity, Relation } from '../../model/types.js';
import { ENTITY_TYPE } from '../../model/entityTypes.js';
import { RELATION_TYPE } from '../../model/relationTypes.js';
import { createPlaceholder, entityDomain, resolveOrPlaceholder, resolveRefDetailed } from './resolver.js';

/**
 * Extract outbound relations from UseCase entities:
 * - primary_actor → UseCaseActor (use_case → actor)
 * - secondary_actors[] → UseCaseSecondaryActor (use_case → actor)
 * - includes[] → UseCaseIncludes, extends[] → UseCaseExtends (use_case → use case)
 * - user_stories[] → UseCaseUserStory (use_case → user story)
 * - processes[] → UseCaseProcess (use_case → process PRC###)
 * - Scenario and branch steps produce screen, UI action, operation and actor relations.
 *   Linked steps read their operation and UI facts from their exact process occurrence.
 *
 * A secondary actor takes its OWN relation type rather than reusing UseCaseActor, because the two
 * make different statements: who starts this, and who else is in it. A consumer that wants "every
 * actor involved" unions the two; one that wants the initiator cannot recover it from a union.
 */
export function extractUseCaseRelations(
  entities: Entity[],
  placeholders: Map<string, Entity>,
  occurrences: GraphOccurrences = graphOccurrences(entities),
): Relation[] {
  const relations: Relation[] = [];

  for (const entity of entities) {
    if (entity.type !== ENTITY_TYPE.UseCase) continue;

    const domain = entityDomain(entity);
    const data = entity.data as Record<string, unknown> | undefined;
    if (!data) continue;

    // primary_actor: single actor_ref
    const primaryActor = data.primary_actor as string | undefined;
    if (typeof primaryActor === 'string' && primaryActor) {
      const targetId = resolveOrPlaceholder(primaryActor, domain, entities, placeholders);
      relations.push({
        id: `${entity.id}--${RELATION_TYPE.UseCaseActor}--${targetId}`,
        source_entity_id: entity.id,
        target_entity_id: targetId,
        type: RELATION_TYPE.UseCaseActor,
      });
    }

    // secondary_actors[]: actor refs. Unsuffixed ids, like primary_actor - these are use-case-level
    // statements, not step-level ones, so nothing can repeat a target within one array.
    const secondaryActors = data.secondary_actors as string[] | undefined;
    if (Array.isArray(secondaryActors)) {
      for (const ref of secondaryActors) {
        if (typeof ref !== 'string' || !ref) continue;
        const targetId = resolveOrPlaceholder(ref, domain, entities, placeholders);
        relations.push({
          id: `${entity.id}--${RELATION_TYPE.UseCaseSecondaryActor}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type: RELATION_TYPE.UseCaseSecondaryActor,
        });
      }
    }

    // includes[] and extends[]: use_case refs. Both point AWAY from this use case - the including
    // one names what it performs, the extending one names what it adds to - so the base use case
    // stays readable on its own and the direction is the one UML draws.
    for (const [key, type] of [
      ['includes', RELATION_TYPE.UseCaseIncludes],
      ['extends', RELATION_TYPE.UseCaseExtends],
    ] as const) {
      const refs = data[key] as string[] | undefined;
      if (!Array.isArray(refs)) continue;
      for (const ref of refs) {
        if (typeof ref !== 'string' || !ref) continue;
        const targetId = resolveOrPlaceholder(ref, domain, entities, placeholders);
        relations.push({
          id: `${entity.id}--${type}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type,
        });
      }
    }

    // user_stories[]: user_story refs
    const userStories = data.user_stories as string[] | undefined;
    if (Array.isArray(userStories)) {
      for (const ref of userStories) {
        if (typeof ref !== 'string' || !ref) continue;
        const targetId = resolveOrPlaceholder(ref, domain, entities, placeholders);
        relations.push({
          id: `${entity.id}--${RELATION_TYPE.UseCaseUserStory}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type: RELATION_TYPE.UseCaseUserStory,
        });
      }
    }

    // processes[]: process refs (PRC###)
    // `processes` from v2.8.10, `stories` before it - one list under two names.
    const stories = (data.processes ?? data.stories) as string[] | undefined;
    if (Array.isArray(stories)) {
      for (const ref of stories) {
        if (typeof ref !== 'string' || !ref) continue;
        const targetId = resolveOrPlaceholder(ref, domain, entities, placeholders);
        relations.push({
          id: `${entity.id}--${RELATION_TYPE.UseCaseProcess}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type: RELATION_TYPE.UseCaseProcess,
        });
      }
    }

    // main_scenario[] and extensions[]: screen, ui_action, operation and actor refs from each step.
    //
    // A step names its performer one of two ways, and only one of them at a time: through the
    // `operation` it carries, whose `initiated_by` says who runs it, or through `actor` when the
    // step is a human act no operation describes. Both reach the same edge types the use case
    // already produces, because naming an actor at step 5 makes the same KIND of statement as
    // naming one as `primary_actor`; what differs is WHERE in the use case it was said.
    //
    // Which is why a step-derived edge carries its step, in the id and in `data`. Without it, two
    // steps naming one target produce byte-identical ids and the global dedupe in `relations/
    // index.ts` keeps one, silently. That is not hypothetical: across the corpus it loses 9 of 284
    // step operation edges and 4 of 6 extension actor edges. `primary_actor`'s id is deliberately
    // left unsuffixed, so it never collides with a step edge and existing ids do not move.
    //
    // The step goes in `data` as well as the id because an id is not an API: a consumer asking
    // which step an actor performs must not have to parse a string to find out. That question is
    // the point of the edge - a process diagram needs per-step performers, while "which actors does
    // this use case involve" is answered by deduplicating on the target.
    //
    // The disambiguator is the ARRAY INDEX, not `step`. Extensions branch AT a step, so two
    // alternatives may both declare `step: 2`, and a number that can repeat cannot make an id
    // unique. `step` is reported in `data`, where repeating is fine because it is the fact rather
    // than the key.
    const declaration = occurrences.byHandle.get(entity.id);
    if (!declaration) continue;
    const projected: ProjectedScenarioStep[] = [];
    for (const { field, row, index } of scenarioRows(data)) {
      if (field === 'extensions' && data.alternative_flows != null) continue;
      const witness = { field, index, ...(typeof row.id === 'string' ? { id: row.id } : {}) };
      const projection: ProjectedScenarioStep = { witness, raw: row, effective: {} };
      projected.push(projection);
      const result = occurrences.resolver.resolve(declaration, row);
      const standalone = result.status === 'standalone';
      if (result.status === 'resolved') {
        const processId = occurrences.handle(result.process);
        if (!processId || typeof result.activity.id !== 'string') continue;
        projection.sourceOccurrence = occurrenceWitness(
          { id: processId, displayId: result.process.id, fileOrigin: result.process.file },
          { activity: result.activity.id, raw: result.step },
        );
        projection.effective = effectiveStepFacts(occurrences, result.facts, result.step, 'operation_ref');
      } else if (result.status === 'standalone') {
        projection.effective = effectiveStepFacts(occurrences, result.facts, row, 'operation');
      } else {
        projection.diagnostic = result;
      }

      const kind = field === 'main_scenario' ? 'main' : 'extension';
      const at = `${kind}-${index}`;
      const stepData = {
        scenario: kind, step: row.step ?? null,
        ...(projection.sourceOccurrence ? { witness, sourceOccurrence: projection.sourceOccurrence } : {}),
      };
      const source = projection.sourceOccurrence;
      if (source) {
        relations.push({
          id: `${source.processEntityId}--${RELATION_TYPE.ActivityUseCase}--${entity.id}--${at}`,
          source_entity_id: source.processEntityId,
          target_entity_id: entity.id,
          type: RELATION_TYPE.ActivityUseCase,
          data: { ...stepData, activity: source.activity, origin: 'occurrence' },
        });
      }
      const pushStepRelation = (type: string, targetId: string, details: Record<string, unknown> = stepData): void => {
        relations.push({
          id: `${entity.id}--${type}--${targetId}--${at}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type,
          data: details,
        });
      };

      // An operation's initiated_by supplies the performer. On a standalone row even an
      // unresolved authored operation retains that precedence.
      const actor = row.actor;
      if (!projection.effective.operation && !(standalone && row.operation) && typeof actor === 'string' && actor) {
        pushStepRelation(RELATION_TYPE.UseCaseActor, resolveOrPlaceholder(actor, domain, entities, placeholders));
      }

      for (const [field, fact, relationType, entityType] of [
        ['screen', projection.effective.screen, RELATION_TYPE.UseCaseScreen, ENTITY_TYPE.Screen],
        ['ui_action', projection.effective.uiAction, RELATION_TYPE.UseCaseUiAction, ENTITY_TYPE.UIAction],
        ['operation', projection.effective.operation, RELATION_TYPE.UseCaseOperation, ENTITY_TYPE.Operation],
      ] as const) {
        if (fact) {
          pushStepRelation(relationType, fact.entityId, {
            ...stepData,
            ...((field === 'screen' && projection.effective.screenSource === 'action') ? { witness, screenSource: 'action' } : {}),
          });
          continue;
        }
        const ref = row[field];
        if (!standalone || typeof ref !== 'string' || !ref) continue;
        // The resolver already found no unique typed target. Preserve the authored reference
        // and any exact candidates as a Missing node for callers that inspect graph diagnostics.
        const exact = resolveRefDetailed(ref, entities.filter(target => target.type === entityType));
        const placeholder = createPlaceholder(ref, exact.status === 'ambiguous' ? exact.handles : undefined);
        if (!placeholders.has(placeholder.id)) placeholders.set(placeholder.id, placeholder);
        pushStepRelation(relationType, placeholder.id);
      }
    }
    if (projected.length) data._scenarioSteps = projected;
    else delete data._scenarioSteps;
  }

  return relations;
}
