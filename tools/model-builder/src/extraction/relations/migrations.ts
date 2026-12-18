import type { Entity, Relation } from '../../model/types.js';
import { ENTITY_TYPE } from '../../model/entityTypes.js';
import { RELATION_TYPE } from '../../model/relationTypes.js';
import { entityDomain, resolveRef } from './resolver.js';
import { migrationDependencies } from '../../migration/migrationDependencies.js';

/**
 * What a migration connects to.
 *
 *   Migration --migration_depends_on-->       Migration   (`dependencies[]`, `depends_on[]`, both documents)
 *   Migration --migration_relates_to_decision--> Decision (`related_decisions[]`, both documents)
 *   Migration --migration_affects-->          anything    (the derived `_affects` list)
 *   Migration --migration_in_change_stream--> ChangeStream (`change_stream_ref`, both documents)
 *   Migration --migration_waits_on_inquiry--> Inquiry (`inquiry_refs[]`, both documents)
 *   Migration --motivation_refs (goal)-->     Goal    (`motivation_refs.goals[]`, both documents)
 *   Migration --migration_executed_by-->      Team    (`executed_by[].team`, both documents)
 *
 * The goals a migration's author says it supports draw the type and predicate a decision's
 * `motivation_refs.goals` draws, so every reader of a goal's `motivation_refs` edges finds the
 * migrations beside the decisions. The list is not compared with the goals of the migration's
 * decisions or leverage points: a migration may carry out one part of a decision, or have a goal of
 * its own.
 *
 * One `migration_depends_on` edge is drawn per predecessor `migrationDependencies` reads: the items
 * of `dependencies`, then the ids of the older `depends_on` it does not already name. A stated
 * reason rides on the edge as `data.reason`: the item's own, or for an id only `depends_on` names,
 * the first entry of `depends_on_reasons` naming it. A dependency without a reason carries none; an
 * entry of `depends_on_reasons` naming a migration absent from `depends_on` draws no edge of its own
 * (semantic validation reports it). The team accountable for a migration (`owned_by`) is drawn
 * by the organizational ownership extractor, as for every other owned entity. The teams that carry
 * it out (`executed_by`) are drawn here, only where the migration lists them: an absent list means
 * the accountable team carries it out alone, and no edge is invented for that reading.
 *
 * ONLY DECLARED FIELDS. Two models in this corpus put `motivation_shift.goals_promoted`,
 * `organization_impact.ownership_after` and `scenario_refs` inside `migration.properties`, which is
 * the open `entity_properties` bag. Twenty-nine typed-looking references sit there and none of them
 * is schema. Deriving edges from an undeclared key makes that key load-bearing without the schema
 * having said so, and the next model that uses the same word for something else is silently wrong.
 *
 * NOTHING IS PLACEHOLDERED. Every other extractor mints a `Missing` node for a ref it cannot
 * resolve, and here that would be wrong three times over. An inquiry a later migration adds does not
 * exist before that migration, so the edge to it appears in the states where it exists and in no
 * other. A change program's `add` targets describe the
 * model AFTER the migration, so a target absent from the graph is the normal case rather than a
 * dangling reference; and one model's `scenario_refs` still names a band retired in v2.8.10, so a
 * placeholder would reintroduce exactly the orphan this step exists to remove. An unresolvable ref
 * produces no edge and no node.
 */
export function extractMigrationRelations(entities: Entity[]): Relation[] {
  const relations: Relation[] = [];

  for (const entity of entities) {
    if (entity.type !== ENTITY_TYPE.Migration) continue;
    const data = entity.data as Record<string, unknown> | undefined;
    if (!data) continue;
    const domain = entityDomain(entity);

    const push = (
      type: string,
      refs: unknown,
      seen: Set<string>,
      dataOf: (ref: string) => Record<string, unknown> | undefined = () => undefined,
      predicate?: string,
    ): void => {
      if (!Array.isArray(refs)) return;
      for (const ref of refs) {
        if (typeof ref !== 'string' || !ref) continue;
        const targetId = resolveRef(ref, domain, entities);
        // Not a dangling reference: see the note above.
        if (!targetId || targetId === entity.id) continue;
        const id = predicate === undefined
          ? `${entity.id}--${type}--${targetId}`
          : `${entity.id}--${type}--${predicate}--${targetId}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const edgeData = dataOf(ref);
        relations.push({
          id,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type,
          ...(predicate === undefined ? {} : { predicate }),
          ...(edgeData ? { data: edgeData } : {}),
        });
      }
    };

    const dependencies = migrationDependencies(data);
    const reasons = new Map(dependencies.map(dependency => [dependency.migration, dependency.reason]));
    const seen = new Set<string>();
    push(RELATION_TYPE.MigrationDependsOn, dependencies.map(dependency => dependency.migration), seen, (ref) => {
      const reason = reasons.get(ref);
      return reason === undefined ? undefined : { reason };
    });
    push(RELATION_TYPE.MigrationRelatesToDecision, data.related_decisions, seen);
    push(RELATION_TYPE.MigrationAffects, data._affects, seen);
    push(RELATION_TYPE.MigrationWaitsOnInquiry, data.inquiry_refs, seen);
    const motivation = data.motivation_refs;
    if (motivation && typeof motivation === 'object' && !Array.isArray(motivation)) {
      const goals = (motivation as Record<string, unknown>).goals;
      push(RELATION_TYPE.MotivationRefs, goals, seen, undefined, 'goal');
    }
    if (typeof data.change_stream_ref === 'string') {
      push(RELATION_TYPE.MigrationInChangeStream, [data.change_stream_ref], seen);
    }
    if (Array.isArray(data.executed_by)) {
      const teams = data.executed_by.map((item: unknown) => (item && typeof item === 'object' ? (item as Record<string, unknown>).team : undefined));
      push(RELATION_TYPE.MigrationExecutedBy, teams, seen);
    }
  }

  return relations;
}
