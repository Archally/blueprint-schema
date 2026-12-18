import type { Entity, Relation } from '../../model/types.js';
import { ENTITY_TYPE } from '../../model/entityTypes.js';
import { RELATION_TYPE } from '../../model/relationTypes.js';
import { resolveOrPlaceholder, entityDomain, resolveRefDetailed } from './resolver.js';
import { declarationOrigin } from './linkEvidence.js';

/**
 * Extract ValueStream relations:
 * - stages[].capabilities[] → Capability (ValueStreamCapability)
 * - stages[].processes[] → Process (StageProcess)
 * - goal_refs[] → Goal (ValueStreamGoal)
 * - metrics[] → KPI (ValueStreamKpi)
 * - primary_actors[] → Actor (ValueStreamActor)
 *
 * And the one edge that points the other way, because it is the only one a value stream does not
 * declare about itself:
 * - Context.value_stream_ref → ValueStream (ContextServesValueStream)
 */
export function extractValueStreamRelations(
  entities: Entity[],
  placeholders: Map<string, Entity>
): Relation[] {
  const relations: Relation[] = [];
  // One filtered array per call, built on first use: the typed resolver indexes it once and reuses
  // the index across every stage, and a model whose stages name no process never builds it.
  let processes: Entity[] | undefined;
  const processesOf = (): Entity[] => {
    processes ??= entities.filter((candidate) => candidate.type === ENTITY_TYPE.Process);
    return processes;
  };

  for (const entity of entities) {
    if (entity.type !== ENTITY_TYPE.ValueStream) continue;

    const domain = entityDomain(entity);
    const data = entity.data as Record<string, unknown> | undefined;
    if (!data) continue;

    // stages[].capabilities[] → Capability
    const stages = data.stages as Array<Record<string, unknown>> | undefined;
    if (Array.isArray(stages)) {
      for (const [stageIndex, stage] of stages.entries()) {
        if (!stage || typeof stage !== 'object') continue;
        relations.push(...stageProcessRelations(entity, processesOf, stage, stageIndex));
        const capabilities = stage.capabilities as string[] | undefined;
        if (!Array.isArray(capabilities)) continue;
        for (const ref of capabilities) {
          if (typeof ref !== 'string' || !ref) continue;
          const targetId = resolveOrPlaceholder(ref, domain, entities, placeholders);
          const relationId = `${entity.id}--${RELATION_TYPE.ValueStreamCapability}--${targetId}`;
          relations.push({
            id: relationId,
            source_entity_id: entity.id,
            target_entity_id: targetId,
            type: RELATION_TYPE.ValueStreamCapability,
            data: { stage: stage.name },
          });
        }
      }
    }

    // goal_refs[] → Goal
    const goalRefs = data.goal_refs as string[] | undefined;
    if (Array.isArray(goalRefs)) {
      for (const ref of goalRefs) {
        if (typeof ref !== 'string' || !ref) continue;
        const targetId = resolveOrPlaceholder(ref, domain, entities, placeholders);
        relations.push({
          id: `${entity.id}--${RELATION_TYPE.ValueStreamGoal}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type: RELATION_TYPE.ValueStreamGoal,
        });
      }
    }

    // metrics[] → KPI (flat array of kpi_ref strings)
    const metrics = data.metrics as string[] | undefined;
    if (Array.isArray(metrics)) {
      for (const ref of metrics) {
        if (typeof ref !== 'string' || !ref) continue;
        const targetId = resolveOrPlaceholder(ref, domain, entities, placeholders);
        relations.push({
          id: `${entity.id}--${RELATION_TYPE.ValueStreamKpi}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type: RELATION_TYPE.ValueStreamKpi,
        });
      }
    }

    // primary_actors[] → Actor
    const primaryActors = data.primary_actors as string[] | undefined;
    if (Array.isArray(primaryActors)) {
      for (const ref of primaryActors) {
        if (typeof ref !== 'string' || !ref) continue;
        const targetId = resolveOrPlaceholder(ref, domain, entities, placeholders);
        relations.push({
          id: `${entity.id}--${RELATION_TYPE.ValueStreamActor}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type: RELATION_TYPE.ValueStreamActor,
        });
      }
    }
  }

  // A bounded context's own statement of the stream it serves. Sourced from the context rather
  // than from the stream, so it sits after the loop above instead of inside it. One ref, so one
  // edge: the n-to-n question is answered by walking the context's capabilities, and this edge
  // never stands in for that walk.
  for (const entity of entities) {
    if (entity.type !== ENTITY_TYPE.Context) continue;
    const data = entity.data as Record<string, unknown> | undefined;
    const ref = data?.value_stream_ref;
    if (typeof ref !== 'string' || !ref) continue;

    const targetId = resolveOrPlaceholder(ref, entityDomain(entity), entities, placeholders);
    relations.push({
      id: `${entity.id}--${RELATION_TYPE.ContextServesValueStream}--${targetId}`,
      source_entity_id: entity.id,
      target_entity_id: targetId,
      type: RELATION_TYPE.ContextServesValueStream,
    });
  }

  return relations;
}

/**
 * `ValueStream --stage_process--> Process`, one edge per process a stage names.
 *
 * A stage is not an entity of this graph - it is carried raw on its value stream - so the edge joins
 * the stream to the process and names the stage on the edge, by its index as well as its name: two
 * stages may share a name, and two stages may name the same process. The reference resolves by exact
 * declared id among processes, scope prefix included. One that resolves to no single process draws
 * no edge and mints no placeholder: `processes` is typed as `process_ref`, so the validator already
 * reports a dangling one.
 */
function stageProcessRelations(
  valueStream: Entity,
  processesOf: () => Entity[],
  stage: Record<string, unknown>,
  stageIndex: number
): Relation[] {
  const references = Array.isArray(stage.processes) ? stage.processes : [];
  if (references.length === 0) return [];
  const processes = processesOf();
  const relations: Relation[] = [];
  for (const [position, reference] of references.entries()) {
    if (typeof reference !== 'string' || !reference) continue;
    const resolution = resolveRefDetailed(reference, processes);
    if (resolution.status !== 'resolved') continue;
    relations.push({
      id: `${valueStream.id}--${RELATION_TYPE.StageProcess}--stage-${stageIndex}--${resolution.handle}`,
      source_entity_id: valueStream.id,
      target_entity_id: resolution.handle,
      type: RELATION_TYPE.StageProcess,
      data: { stage: stage.name, stage_index: stageIndex, origin: 'stated' },
      origin_ref: declarationOrigin(valueStream, `stages[${stageIndex}].processes[${position}]`),
    });
  }
  return relations;
}
