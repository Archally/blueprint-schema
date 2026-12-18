import type { Entity, Relation } from './types.js';
import { ENTITY_TYPE } from './entityTypes.js';
import { RELATION_TYPE } from './relationTypes.js';
import { resolveRefDetailed } from '../extraction/relations/resolver.js';

/**
 * Which capabilities a route through a process uses, activity by activity.
 *
 * An activity states the capabilities it uses in `capabilities`, and the model builder draws each one
 * it can resolve as an `activity_capability` edge from the process, naming the activity. Those edges
 * are this module's stated source, so the footprint and the graph agree by construction.
 *
 * Where an activity's list has no entries - absent or empty - the capabilities that realize its
 * operations stand in, marked `derived`. Its operations are the ones its steps name, each step falling
 * back to the activity's `entry_operation`, or the entry operation alone where it has no steps: the
 * same reading the process's own step list takes. Each resolves by exact declared id among
 * operations, and its capabilities are read from the finished `capability_operation` edges, which
 * is why this runs on a built model. A list with entries is the activity's whole statement, even
 * where none of them resolves: the fallback never second-guesses a stated list.
 *
 * The aggregate `process_supports_capability` edge stays as it is: it answers the same question for
 * the whole process from its operations alone, and has no activity to name.
 *
 * The route is the activity ids in the order they are visited. Omitted, it is every activity in the
 * order the process lists them. A route id that names no single activity of the process is reported
 * in `omitted`, never guessed. An activity visited twice appears twice in `activities`.
 */

export type CapabilityOrigin = 'stated' | 'derived';

export interface ActivityCapabilityUse {
  /** The capability's internal entity id. */
  capability: string;
  origin: CapabilityOrigin;
  /** Derived only: the operations, by internal id, whose capability this is. */
  operations?: string[];
  /** Derived only: the sorted distinct `origin` values of the contributing `capability_operation` edges. */
  via?: string[];
}

export interface ActivityFootprint {
  activity: string;
  capabilities: ActivityCapabilityUse[];
}

export interface CapabilityOnRoute {
  capability: string;
  /** `stated` before `derived` where both occur. */
  origins: CapabilityOrigin[];
  /** The activities that use it, distinct, in route order. */
  activities: string[];
}

export interface ProcessCapabilityFootprint {
  /** One entry per visited activity, in route order. */
  activities: ActivityFootprint[];
  /** The union, in order of first use on the route. */
  capabilities: CapabilityOnRoute[];
  /** Route ids that name no single activity of the process. */
  omitted: string[];
}

type ActivityRecord = Record<string, unknown>;

function isRecord(value: unknown): value is ActivityRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function compare(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

/** The operation references an activity runs, as the process's step list reads them. */
function operationReferencesOf(activity: ActivityRecord): string[] {
  const entry = typeof activity.entry_operation === 'string' ? activity.entry_operation : undefined;
  const steps = Array.isArray(activity.steps) ? activity.steps.filter(isRecord) : [];
  const references = steps.length > 0
    ? steps.map((step) => (typeof step.operation_ref === 'string' ? step.operation_ref : entry))
    : [entry];
  return references.filter((reference): reference is string => typeof reference === 'string' && reference.length > 0);
}

export function processCapabilityFootprint(
  model: { entities: Entity[]; relations: Relation[] },
  processId: string,
  route?: readonly string[]
): ProcessCapabilityFootprint {
  const process = model.entities.find((entity) => entity.id === processId && entity.type === ENTITY_TYPE.Process);
  const listed = Array.isArray(process?.data?.activities) ? (process.data.activities as unknown[]).filter(isRecord) : [];

  const activitiesById = new Map<string, ActivityRecord[]>();
  for (const activity of listed) {
    if (typeof activity.id !== 'string') continue;
    const bucket = activitiesById.get(activity.id) ?? [];
    bucket.push(activity);
    activitiesById.set(activity.id, bucket);
  }

  const statedByActivity = new Map<string, string[]>();
  const capabilitiesByOperation = new Map<string, Map<string, string>>();
  for (const relation of model.relations) {
    if (relation.type === RELATION_TYPE.ActivityCapability && relation.source_entity_id === processId) {
      const activityId = (relation.data as { activity?: unknown } | undefined)?.activity;
      if (typeof activityId !== 'string') continue;
      const bucket = statedByActivity.get(activityId) ?? [];
      if (!bucket.includes(relation.target_entity_id)) bucket.push(relation.target_entity_id);
      statedByActivity.set(activityId, bucket);
    }
    if (relation.type === RELATION_TYPE.CapabilityOperation) {
      const origin = (relation.data as { origin?: unknown } | undefined)?.origin;
      const bucket = capabilitiesByOperation.get(relation.target_entity_id) ?? new Map<string, string>();
      bucket.set(relation.source_entity_id, typeof origin === 'string' ? origin : 'operation');
      capabilitiesByOperation.set(relation.target_entity_id, bucket);
    }
  }

  const operations = model.entities.filter((entity) => entity.type === ENTITY_TYPE.Operation);
  const derivedOf = (activity: ActivityRecord): ActivityCapabilityUse[] => {
    const byCapability = new Map<string, { operations: string[]; via: Set<string> }>();
    for (const reference of operationReferencesOf(activity)) {
      const resolution = resolveRefDetailed(reference, operations);
      if (resolution.status !== 'resolved') continue;
      for (const [capabilityId, origin] of capabilitiesByOperation.get(resolution.handle) ?? []) {
        const bucket = byCapability.get(capabilityId) ?? { operations: [], via: new Set<string>() };
        if (!bucket.operations.includes(resolution.handle)) bucket.operations.push(resolution.handle);
        bucket.via.add(origin);
        byCapability.set(capabilityId, bucket);
      }
    }
    return [...byCapability].map(([capability, bucket]) => ({
      capability,
      origin: 'derived' as const,
      operations: bucket.operations,
      via: [...bucket.via].sort(compare),
    }));
  };

  const visited = route ?? listed.map((activity) => activity.id).filter((id): id is string => typeof id === 'string');
  const activities: ActivityFootprint[] = [];
  const omitted: string[] = [];
  const union = new Map<string, { origins: Set<CapabilityOrigin>; activities: string[] }>();

  for (const activityId of visited) {
    const matches = activitiesById.get(activityId) ?? [];
    if (matches.length !== 1) {
      omitted.push(activityId);
      continue;
    }
    const activity = matches[0]!;
    const statedList = Array.isArray(activity.capabilities) ? activity.capabilities : [];
    const capabilities: ActivityCapabilityUse[] = statedList.length > 0
      ? (statedByActivity.get(activityId) ?? []).map((capability) => ({ capability, origin: 'stated' as const }))
      : derivedOf(activity);
    activities.push({ activity: activityId, capabilities });
    for (const use of capabilities) {
      const entry = union.get(use.capability) ?? { origins: new Set<CapabilityOrigin>(), activities: [] };
      entry.origins.add(use.origin);
      if (!entry.activities.includes(activityId)) entry.activities.push(activityId);
      union.set(use.capability, entry);
    }
  }

  const originOrder: CapabilityOrigin[] = ['stated', 'derived'];
  return {
    activities,
    capabilities: [...union].map(([capability, entry]) => ({
      capability,
      origins: originOrder.filter((origin) => entry.origins.has(origin)),
      activities: entry.activities,
    })),
    omitted,
  };
}
