import { effectiveStepFacts, graphOccurrences } from '../../activityOccurrences.js';
import type { GraphOccurrences } from '../../activityOccurrences.js';
import type { Entity, Relation } from '../../model/types.js';
import { ENTITY_TYPE } from '../../model/entityTypes.js';
import { RELATION_TYPE } from '../../model/relationTypes.js';
import { createPlaceholder, entityDomain, resolveRef, resolveRefDetailed } from './resolver.js';
import type { OperationDetail } from '../entities/story.js';
import { declarationOrigin } from './linkEvidence.js';

/**
 * Build Story → Operation relations from Story entities' operationsDetail.
 *
 * Each step's `operationRef` is resolved by the shared resolution function: it names the operation
 * whose declared id is the same string, wherever that operation's file sits and whatever the file is
 * called. A ref that names nothing, or names a string several operations declare, gets a Missing
 * placeholder; an ambiguous one's placeholder lists every operation that declares the string, so the
 * edge never goes to one of them.
 *
 * The outcome is written back onto the step, which makes this pass the only writer of `resolved`
 * and `resolvedEntityId`: `true` and the operation's internal id when the ref resolves, `false` and
 * no id otherwise. The step and the edge therefore always name the same entity.
 */
export function buildStoryRelations(
  entities: Entity[],
  placeholders: Map<string, Entity>,
  occurrences: GraphOccurrences = graphOccurrences(entities),
): Relation[] {
  const relations: Relation[] = [];

  const storyEntities = entities.filter((e) => e.type === ENTITY_TYPE.Process);
  // One filtered array per target type list per call, built on first use: the typed resolver caches
  // its index by array identity, so every process and every reference of one kind reuses one index.
  const entitiesByTypes = new Map<string, Entity[]>();
  const entitiesOfTypes = (targetTypes: readonly string[]): Entity[] => {
    const key = targetTypes.join('|');
    let filtered = entitiesByTypes.get(key);
    if (!filtered) {
      filtered = entities.filter((entity) => targetTypes.includes(entity.type));
      entitiesByTypes.set(key, filtered);
    }
    return filtered;
  };

  for (const story of storyEntities) {
    const details = (story.data as { operationsDetail?: OperationDetail[] })?.operationsDetail ?? [];

    const processDeclaration = occurrences.byHandle.get(story.id);
    for (const op of details) {
      const source = op.sourceOccurrence;
      if (source && processDeclaration) {
        const { raw } = source;
        const facts = occurrences.resolver.facts(raw, processDeclaration, 'operation_ref');
        op.effective = effectiveStepFacts(occurrences, facts, raw, 'operation_ref');
      }
      const ref = source ? source.raw.operation_ref : op.operationRef;
      // Absent ref → informational step (e.g. a narrative activity with no operation). Skip.
      if (typeof ref !== 'string' || !ref) continue;

      // `op` is the element of `story.data.operationsDetail`, so the writes below reach the model.
      const target = op.effective?.operation?.entityId;
      const exact = target ? undefined : resolveRefDetailed(ref, source ? entitiesOfTypes([ENTITY_TYPE.Operation]) : entities);
      // The portable resolver decides the occurrence target. Exact lookup can still supply
      // candidate IDs for its diagnostic, even when it cannot supply a valid target.
      const resolution = target ? { status: 'resolved' as const, handle: target }
        : source && exact?.status === 'resolved' ? undefined : exact;
      let targetId: string;
      if (resolution?.status === 'resolved') {
        targetId = resolution.handle;
        op.resolved = true;
        op.resolvedEntityId = targetId;
      } else {
        const placeholder = createPlaceholder(ref, resolution?.status === 'ambiguous' ? resolution.handles : undefined);
        if (!placeholders.has(placeholder.id)) {
          placeholders.set(placeholder.id, placeholder);
        }
        targetId = placeholder.id;
        op.resolved = false;
        delete op.resolvedEntityId;
        // Log warning per step: optional in Node (no console in tests is fine)
        if (typeof process !== 'undefined' && process.env?.NODE_ENV !== 'test') {
          // eslint-disable-next-line no-console
          console.warn(
            `Story operation '${op.name}' (ref: ${ref}) resolved to ${resolution?.status === 'ambiguous' ? 'several entities' : 'no entity'} in the model; created placeholder.`
          );
        }
      }

      relations.push({
        id: `${story.id}_orders_${targetId}_${op.position}`,
        source_entity_id: story.id,
        target_entity_id: targetId,
        type: RELATION_TYPE.ProcessOrdersOperation,
        predicate: `orders at position ${op.position}`,
        data: {
          position: op.position,
          component: op.component,
          ...(op.sourceOccurrence ? { sourceOccurrence: op.sourceOccurrence } : {}),
        },
      });
    }

    relations.push(...buildSubprocessCalls(story, entities));
    relations.push(...buildWorkProcessRelations(story, entitiesOfTypes));
  }

  return relations;
}

/**
 * `Process --calls_subprocess--> Process`, one edge per activity that names a process to run.
 *
 * The call is declared on the ACTIVITY and the edge joins the two processes, because an activity is
 * not an entity of this graph - it is carried raw on its process. The activity is named on the edge
 * instead, so a reader can say which point of the caller runs the callee.
 *
 * A ref that resolves to nothing draws NO edge and mints no placeholder, unlike the operation refs
 * above. `calls_subprocess` is typed as a `process_ref` in the schema, so the validator's derived
 * reference keys already report a dangling one as a cross-reference error; a `Missing` node here
 * would be the same defect stated twice, once as a finding and once as something that looks like
 * part of the model.
 */
function buildSubprocessCalls(story: Entity, entities: Entity[]): Relation[] {
  const activities = (story.data as { activities?: Array<Record<string, unknown>> })?.activities;
  if (!Array.isArray(activities)) return [];

  const sourceDomain = entityDomain(story);
  const relations: Relation[] = [];

  for (const activity of activities) {
    if (!activity || typeof activity !== 'object') continue;
    const ref = activity.calls_subprocess;
    if (typeof ref !== 'string' || ref.length === 0) continue;

    const targetId = resolveRef(ref, sourceDomain, entities);
    if (!targetId || targetId === story.id) continue;

    const from = typeof activity.id === 'string' ? activity.id : null;
    relations.push({
      id: `${story.id}_calls_${targetId}${from ? `_${from}` : ''}`,
      source_entity_id: story.id,
      target_entity_id: targetId,
      type: RELATION_TYPE.ProcessCallsSubprocess,
      predicate: from ? `calls as a subprocess at ${from}` : 'calls as a subprocess',
      data: from ? { activity: from } : undefined,
    });
  }

  return relations;
}

/** An `owner_ref` names an actor or a team. */
const OWNER_TYPES = [ENTITY_TYPE.Actor, ENTITY_TYPE.Team] as const;
/** A `rule_ref` names a rule of any of the five prefixed kinds. */
const RULE_TYPES = [ENTITY_TYPE.StructuralRule, ENTITY_TYPE.ClassificationRule, ENTITY_TYPE.DerivationRule,
  ENTITY_TYPE.EquivalenceRule, ENTITY_TYPE.ValidationRule] as const;

/** Activity facts join their containing process to typed declarations, never to a name-only item. */
function buildWorkProcessRelations(process: Entity, entitiesOfTypes: (targetTypes: readonly string[]) => Entity[]): Relation[] {
  const data = (process.data ?? {}) as Record<string, unknown>;
  const relations: Relation[] = [];
  const records = (value: unknown): Record<string, unknown>[] => Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object') : [];
  const link = (reference: unknown, targetType: string | readonly string[], type: string, identity: string, details: Record<string, unknown>, selector?: string) => {
    if (typeof reference !== 'string' || !reference) return;
    const targetTypes: readonly string[] = typeof targetType === 'string' ? [targetType] : targetType;
    const resolution = resolveRefDetailed(reference, entitiesOfTypes(targetTypes));
    if (resolution.status !== 'resolved') return;
    relations.push({
      id: `${process.id}--${type}--${identity}--${resolution.handle}`,
      source_entity_id: process.id,
      target_entity_id: resolution.handle,
      type,
      data: details,
      ...(selector ? { origin_ref: declarationOrigin(process, selector) } : {}),
    });
  };
  // A lane has no declaration id: retain its original position, including malformed siblings.
  const lanes = Array.isArray(data.lanes) ? data.lanes : [];
  for (const [position, lane] of lanes.entries()) {
    if (!lane || typeof lane !== 'object') continue;
    link(lane.team, ENTITY_TYPE.Team, RELATION_TYPE.ProcessLaneTeam, `lane-${position}`, { lane: position });
    link(lane.actor, ENTITY_TYPE.Actor, RELATION_TYPE.ProcessLaneActor, `lane-${position}`,
      { lane: position }, `lanes[${position}].actor`);
  }
  for (const activity of records(data.activities)) {
    const activityId = activity.id;
    if (typeof activityId !== 'string') continue;
    // triggered_by also accepts operations. Only an exact, unique Actor declaration counts here.
    const triggers = Array.isArray(activity.triggered_by) ? activity.triggered_by : [];
    for (const [position, reference] of triggers.entries()) {
      link(reference, ENTITY_TYPE.Actor, RELATION_TYPE.ActivityTriggeredByActor, `${activityId}-${position}`,
        { activity: activityId }, `activities[id=${encodeURIComponent(activityId)}].triggered_by[${position}]`);
    }
    // A stated capability is an edge whether or not the activity names an operation, so manual work
    // states it too. The activity is part of the edge's identity, so two activities of one process
    // that name the same capability give two edges.
    const capabilities = Array.isArray(activity.capabilities) ? activity.capabilities : [];
    for (const [position, reference] of capabilities.entries()) {
      link(reference, ENTITY_TYPE.Capability, RELATION_TYPE.ActivityCapability, `${activityId}-${position}`,
        { activity: activityId, origin: 'stated' }, `activities[id=${encodeURIComponent(activityId)}].capabilities[${position}]`);
    }
    // A use case placed on an activity is drawn from the process that contains the activity, also when
    // the activity calls a subprocess: the placement says where in THIS process the path runs.
    const useCases = Array.isArray(activity.use_cases) ? activity.use_cases : [];
    for (const [position, reference] of useCases.entries()) {
      link(reference, ENTITY_TYPE.UseCase, RELATION_TYPE.ActivityUseCase, `${activityId}-${position}`,
        { activity: activityId, origin: 'stated' }, `activities[id=${encodeURIComponent(activityId)}].use_cases[${position}]`);
    }
    for (const [position, tool] of records(activity.tools).entries()) {
      link(tool.party, ENTITY_TYPE.Party, RELATION_TYPE.ActivityUsesTool, `${activityId}-${position}`, { activity: activityId });
    }
    for (const [field, direction] of [['inputs', 'input'], ['outputs', 'output']] as const) {
      for (const [position, artifact] of records(activity[field]).entries()) {
        link(artifact.concept, ENTITY_TYPE.Concept, RELATION_TYPE.ActivityArtifactConcept,
          `${activityId}-${direction}-${position}`, { activity: activityId, direction });
      }
    }
    for (const [position, handover] of records(activity.hands_over_to).entries()) {
      const details = { activity: activityId, ...(typeof handover.activity === 'string' ? { receivingActivity: handover.activity } : {}) };
      const receivingActivities = records(data.activities).filter(candidate => candidate.id === handover.activity);
      if (typeof handover.activity === 'string' && receivingActivities.length === 1) {
        link(process.displayId, ENTITY_TYPE.Process, RELATION_TYPE.ActivityHandsOverTo, `${activityId}-${position}-activity`, details);
      }
      link(handover.process, ENTITY_TYPE.Process, RELATION_TYPE.ActivityHandsOverTo, `${activityId}-${position}-process`, details);
      link(handover.team, ENTITY_TYPE.Team, RELATION_TYPE.ActivityHandsOverTo, `${activityId}-${position}-team`, details);
    }
    // A stage question or a gate is cited as `<activity>/<key>`; each typed field it names is one edge
    // whose data carries the activity, the key and the field, so a reader can list them per activity.
    for (const [position, question] of records(activity.questions).entries()) {
      const details = (role: string) => ({ activity: activityId, key: question.key, role });
      const identity = (role: string) => `${activityId}-${position}-${role}`;
      link(question.asked_by, ENTITY_TYPE.Actor, RELATION_TYPE.ActivityQuestion, identity('asked_by'), details('asked_by'));
      link(question.asked_of, OWNER_TYPES, RELATION_TYPE.ActivityQuestion, identity('asked_of'), details('asked_of'));
      const answer = question.answer as Record<string, unknown> | undefined;
      link(answer?.concept, ENTITY_TYPE.Concept, RELATION_TYPE.ActivityQuestion, identity('answer'), details('answer'));
    }
    for (const [position, gate] of records(activity.gates).entries()) {
      const details = (role: string) => ({ activity: activityId, key: gate.key, role });
      const identity = (role: string) => `${activityId}-${position}-${role}`;
      link(gate.evaluated_by, OWNER_TYPES, RELATION_TYPE.ActivityGate, identity('evaluated_by'), details('evaluated_by'));
      link(gate.rule, RULE_TYPES, RELATION_TYPE.ActivityGate, identity('rule'), details('rule'));
      const evidence = gate.evidence as Record<string, unknown> | undefined;
      link(evidence?.concept, ENTITY_TYPE.Concept, RELATION_TYPE.ActivityGate, identity('evidence'), details('evidence'));
    }
  }
  return relations;
}
