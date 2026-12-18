/**
 * Filter BlueprintModel by domain (first path segment of the written file).
 * Used for per-domain Software Design export and viewer.
 */
import { entitySliceOf, writtenFileOf } from '../migration/changes/placeAsWritten.js';

import type { BlueprintModel } from './types.js';

import type { OperationDetail } from '../extraction/entities/story.js';
import { scenarioStepsOf, useCasePathEntities, useCasePathTargets } from './useCasePaths.js';

/**
 * Returns a copy of the blueprint narrowed to one domain: every entity whose written file names it,
 * plus the actors and systems the slice REFERENCES, and the relations between what is kept.
 *
 * ── Why a referenced actor comes along ────────────────────────────────────────────────────────
 * A slice's stories are started by whoever the model says starts them, and that role is often
 * declared in another slice - one vocabulary file describing a person several flows name. Keeping
 * only what the directory holds drops that actor while keeping the story that names it, and the
 * reference then resolves to nothing: the board draws a grey sticky labelled with a bare id and the
 * key calls it a unit it could not classify. That is a false statement about a thing the model names
 * precisely, and it is made loudest in the slices whose neighbours do the most work.
 *
 * So the kept set is closed over ONE hop, for ACTORS and SYSTEMS only: an entity of either type that
 * a kept entity is joined to, in either direction. Reading the relation rather than a list of
 * relation names is deliberate - `initiated_by`, `user_story_actor`, `use_case_actor` and whatever
 * the next schema version adds are the same question, and a list of names here would answer it
 * correctly until the day it silently stopped.
 *
 * ── Why an operation a PROCESS IN THIS SLICE names comes along too ───────────────────────────
 * The same argument, one relation further along, and the earlier version of this comment declined
 * it on a premise that turned out to be about the wrong set. "A command from a neighbouring slice
 * is not part of this slice's flow" is true of an arbitrary neighbour; it is false of the one case
 * that reaches a board, which is a command a process IN THIS SLICE names as one of its own steps.
 * That process is kept, its step list is kept, and the step's target was not - so the board drew a
 * grey sticky whose visible text was `inventory-domain.yaml-inventory.CMD001`, an internal address
 * that changes whenever a file is renamed, under a legend calling it a unit the board could not
 * classify. `bp node ecommerce inventory.CMD001` returns "Reserve Stock", a command with 20
 * relations. That is a false statement about a thing the model names precisely, which is the same
 * sentence the actor paragraph above ends on.
 *
 * It is narrower than it sounds, because both ends are pinned: the INSIDE entity must be a
 * `Process` and the OUTSIDE one an `Operation`. A process's step list is a closed, authored set,
 * so this cannot walk. Measured 2026-09-26 it carries 2 operations into `orders` and 12 into
 * `shop-admin` on `projects/ecommerce`, and 8 into `shop` on `projects/prestashop`; every other
 * slice of both models is unchanged. A subprocess CALL is deliberately not followed: carrying a
 * neighbouring process in would add a whole second story to the board, which is a different
 * statement from completing the one already drawn.
 *
 * Process occurrence UI and effective use-case facts also carry their direct targets across slices.
 * Use cases keep the operation, screen and UI action each scenario or branch resolves to, including
 * when a process supplies those facts. The process address stays on the occurrence witness.
 * Older model snapshots carry only the main-scenario targets of use cases drawn as paths.
 *
 * The closure stops there. It is still not a general reachability walk.
 */
export function filterBlueprintByDomain<M extends object>(
  blueprint: Pick<BlueprintModel, 'entities' | 'relations'> & {metadata: M},
  domain: string,
  options: {validateUseCaseOrder?: boolean} = {},
) {
  const prefix = domain.endsWith('/') ? domain : `${domain}/`;
  const entities = blueprint.entities.filter(
    (entity) => {
      const file = writtenFileOf(entity)?.replace(/\\/g, '/');
      return file != null && (file === domain || file.startsWith(prefix));
    }
  );
  const entityIds = new Set(entities.map((e) => e.id));

  // Two passes, in this order, and not a loop to a fixpoint - a fixpoint IS the reachability walk
  // this closure exists not to be. A Map keeps insertion order, so two runs over one model produce
  // the same array and an artifact rendered from it stays byte-reproducible.
  const carried = new Map<string, BlueprintModel['entities'][number]>();
  const byId = new Map(blueprint.entities.map((entity) => [entity.id, entity]));

  // Pass 1 - the operations a process INSIDE this slice names as its own steps.
  for (const relation of blueprint.relations) {
    if (!entityIds.has(relation.source_entity_id)) continue;
    if (entityIds.has(relation.target_entity_id)) continue;
    const target = byId.get(relation.target_entity_id);
    if (!target || target.type !== 'Operation') continue;
    if (byId.get(relation.source_entity_id)?.type !== 'Process') continue;
    carried.set(target.id, target);
  }
  // Occurrence facts were resolved on the full graph. Keep their direct targets without
  // bringing in another process as a path.
  const carry = (targetId: string | undefined) => {
    if (!targetId || entityIds.has(targetId) || carried.has(targetId)) return;
    const target = byId.get(targetId);
    if (target) carried.set(targetId, target);
  };
  for (const entity of entities) {
    if (entity.type === 'Process') {
      const details = (entity.data as { operationsDetail?: OperationDetail[] } | undefined)?.operationsDetail ?? [];
      for (const { effective } of details) {
        carry(effective?.screen?.entityId);
        carry(effective?.uiAction?.entityId);
      }
    }
    if (entity.type === 'UseCase') {
      for (const step of scenarioStepsOf(entity)) {
        carry(step.effective.operation?.entityId);
        carry(step.effective.screen?.entityId);
        carry(step.effective.uiAction?.entityId);
      }
    }
  }

  // Pass 1b - what a use case drawn as a path INSIDE this slice names from another one.
  for (const useCase of useCasePathEntities(blueprint)) {
    if (!entityIds.has(useCase.id)) continue;
    for (const targetId of useCasePathTargets(useCase, blueprint, options.validateUseCaseOrder)) {
      carry(targetId);
    }
  }

  // Pass 2 - the actors and systems anything kept references, in either direction. It runs AFTER
  // pass 1 and over a frozen set, so a step carried in above brings its own initiator with it: the
  // board draws that actor beside the command, and without this pass it drew a stand-in instead.
  // Frozen rather than live, so pass 2 cannot cascade off its own additions.
  const reached = new Set([...entityIds, ...carried.keys()]);
  for (const relation of blueprint.relations) {
    const sourceInside = reached.has(relation.source_entity_id);
    const targetInside = reached.has(relation.target_entity_id);
    if (sourceInside === targetInside) continue;
    const outside = byId.get(sourceInside ? relation.target_entity_id : relation.source_entity_id);
    if (!outside || reached.has(outside.id)) continue;
    if (outside.type !== 'Actor' && outside.type !== 'Service') continue;
    carried.set(outside.id, outside);
  }
  // Preserve a concern's explicit capability pin even when the capability is root-declared or
  // in another slice. Do this after the closure above: capability ownership and operations must
  // not pull in board targets or turn this association into a placement on another context.
  for (const relation of blueprint.relations) {
    if (!entityIds.has(relation.source_entity_id)) continue;
    const source = byId.get(relation.source_entity_id);
    const target = byId.get(relation.target_entity_id);
    if (target?.type !== 'Capability' || entityIds.has(target.id)) continue;
    if ((source?.type === 'Risk' && relation.type === 'risk_affects')
      || (source?.type === 'Inquiry' && relation.type === 'inquiry_affects')) carried.set(target.id, target);
  }
  const kept = carried.size > 0 ? [...entities, ...carried.values()] : entities;

  const keptIds = new Set(kept.map((e) => e.id));
  const relations = blueprint.relations.filter(
    (r) => keptIds.has(r.source_entity_id) && keptIds.has(r.target_entity_id)
  );
  return {
    entities: kept,
    relations,
    metadata: {
      ...blueprint.metadata,
      total_entities: kept.length,
      total_relations: relations.length,
    },
  };
}

/**
 * Collect unique domain identifiers from blueprint entities (leading directory of the written file).
 * Useful for export script and API to list available SD domains.
 *
 * A domain is a DIRECTORY. Files at the model root - `decisions.yaml`, `roadmap.yaml`,
 * `prestashop.arch.yaml` - describe the model as a whole and belong to no domain, so they are
 * skipped rather than each contributing its own filename to the list. Passing one back to
 * `filterBlueprintByDomain` would narrow the model to that single file, which reads as a domain
 * with one file in it rather than as the mistake it is.
 */
export function getDomainsFromBlueprint(blueprint: Pick<BlueprintModel, 'entities'>): string[] {
  const domains = new Set<string>();
  for (const e of blueprint.entities) {
    const slice = entitySliceOf(e);
    if (slice) domains.add(slice);
  }
  return [...domains].sort();
}
