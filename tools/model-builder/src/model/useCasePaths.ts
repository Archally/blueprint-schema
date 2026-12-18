import type { ActivityOccurrenceWitness, EffectiveStepFacts, ProjectedScenarioStep, ScenarioWitness } from '../activityOccurrences.js';
import { normalizeUseCaseStepOrder } from './useCaseStepOrder.js';
/**
 * Which use cases are drawn as story paths, and what each one contributes.
 *
 * A board's spine is its story paths. A process is one, always. A use case is one only where its
 * slice states no process at all and the use case names none: there the use case is the slice's only
 * statement of time order, and a board without it draws every unit of the slice in "not on a story
 * path" heaps although the model says, step by step, what happens. Where the slice states a process,
 * the process is the path and a use case stays off the board.
 *
 * ── The slice ──────────────────────────────────────────────────────────────────────────────────
 * The leading directory of the file that declares the use case, which is the key the per-slice
 * narrowing (`filterBlueprintByDomain`) and the slice list (`getDomainsFromBlueprint`) already use.
 * A narrowing keeps every process of its slice and none of another's, so asking the question of a
 * narrowed model and of the whole model gives the same answer, and a slice's board agrees with its
 * part of a whole-model board.
 *
 * ── A step ─────────────────────────────────────────────────────────────────────────────────────
 * Each main-scenario step contributes, in this order, the actor it names (where it names one), its
 * screen, its UI action and its operation. The screen and the UI action are read models the Process
 * and Software Design levels already carry; the operation is treated exactly as a process step's,
 * so a command still brings its produced and translated events and its own initiator. The order is
 * the translator's own: a UI action sits after the actor and before the command it triggers, and a
 * screen precedes its command.
 *
 * New models carry effective operation and UI facts alongside the authored scenario.
 * Actor targets and legacy model snapshots still read the existing step edges. An unresolved
 * reference keeps its written label, and an invalid occurrence keeps its scenario label and
 * diagnostic, so a board can draw a stand-in without inventing a target.
 *
 * Alternative flows are not on the path; `useCasePathOmissions` counts them so a renderer can say so.
 */
import { entitySliceOf } from '../migration/changes/placeAsWritten.js';

import type { BlueprintModel, Entity } from './types.js';

type PathGraph = Pick<BlueprintModel, 'entities' | 'relations'>;

const PROCESS_TYPE = 'Process';
const USE_CASE_TYPE = 'UseCase';
const MISSING_TYPE = 'Missing';

/** The relation types a use case's steps produce, by the step field each one reads. */
const STEP_RELATION = {
  actor: 'use_case_actor',
  screen: 'use_case_screen',
  ui_action: 'use_case_ui_action',
  operation: 'use_case_operation',
} as const;

type StepField = keyof typeof STEP_RELATION;
const EFFECTIVE_FIELD = { screen: 'screen', ui_action: 'uiAction', operation: 'operation' } as const;

export function scenarioStepsOf(useCase: Entity): readonly ProjectedScenarioStep[] {
  return (useCase.data as { _scenarioSteps?: ProjectedScenarioStep[] } | undefined)?._scenarioSteps ?? [];
}
const STEP_FIELDS: readonly StepField[] = ['actor', 'screen', 'ui_action', 'operation'];

/**
 * One entry of a path, in the shape a process's `operationsDetail` has, plus the timeline type where
 * the step field already says it: a screen and a UI action are read models and a step's actor is an
 * actor, which an operation's `kind` cannot say. Absent on an operation, whose type is read off it.
 */
export interface UseCasePathStep {
  name: string;
  resolved: boolean;
  resolvedEntityId?: string;
  position: number;
  entryType?: 'read_model' | 'actor';
  /** `<use case id>/<step>`: the main-scenario step this entry belongs to, where the step is numbered. */
  stepKey?: string;
  witness?: ScenarioWitness;
  sourceOccurrence?: ActivityOccurrenceWitness;
  diagnostic?: ProjectedScenarioStep['diagnostic'];
}

/** The leading directory of an entity's file: its slice, or `''` for a file at the model root. */
export function sliceOf(entity: { fileOrigin?: string; data?: unknown }): string {
  return entitySliceOf(entity) ?? '';
}

function namedProcesses(useCase: Entity): string[] {
  const data = (useCase.data ?? {}) as { processes?: unknown; stories?: unknown };
  const list = data.processes ?? data.stories;
  return Array.isArray(list) ? list.filter((ref): ref is string => typeof ref === 'string' && ref.length > 0) : [];
}

/**
 * The use cases drawn as story paths, in the model's order: each names no process and sits in a
 * slice that declares none.
 */
export function useCasePathEntities(blueprint: Pick<PathGraph, 'entities'>): Entity[] {
  const slicesWithProcess = new Set(
    blueprint.entities.filter((entity) => entity.type === PROCESS_TYPE).map((entity) => sliceOf(entity)),
  );
  return blueprint.entities.filter((entity) => entity.type === USE_CASE_TYPE
    && namedProcesses(entity).length === 0
    && !slicesWithProcess.has(sliceOf(entity)));
}

interface ScenarioStep {
  step?: unknown;
  action?: unknown;
  actor?: unknown;
  screen?: unknown;
  ui_action?: unknown;
  operation?: unknown;
}

function mainScenario(useCase: Entity): ScenarioStep[] {
  const scenario = (useCase.data as { main_scenario?: unknown } | undefined)?.main_scenario;
  return Array.isArray(scenario) ? scenario.filter((step): step is ScenarioStep => Boolean(step) && typeof step === 'object') : [];
}

/**
 * The targets of one use case's main-scenario step edges, as queues keyed by relation type and the
 * step's number, consumed in scenario order. A queue rather than a single slot, so two steps sharing
 * a number (or both declaring none) still each get their own edge.
 */
function stepTargets(useCase: Entity, blueprint: PathGraph): Map<string, string[]> {
  const wanted = new Set<string>(Object.values(STEP_RELATION));
  const queues = new Map<string, string[]>();
  for (const relation of blueprint.relations) {
    if (relation.source_entity_id !== useCase.id || !wanted.has(relation.type)) continue;
    const data = relation.data as { scenario?: unknown; step?: unknown } | undefined;
    if (data?.scenario !== 'main') continue;
    const key = `${relation.type}|${String(data.step ?? '')}`;
    const queue = queues.get(key);
    if (queue) queue.push(relation.target_entity_id);
    else queues.set(key, [relation.target_entity_id]);
  }
  return queues;
}

/** The path one use case contributes, step by step, in the shape a process's step list has. */
export function useCasePathSteps(useCase: Entity, blueprint: PathGraph): UseCasePathStep[] {
  const scenario = mainScenario(useCase) as Record<string, unknown>[];
  const order = normalizeUseCaseStepOrder(useCase.displayId, scenario);
  if (order.status === 'invalid') {
    throw new Error(order.diagnostics.map(diagnostic => diagnostic.message).join('; '));
  }
  const requiresConstraintView = scenario.some((step, sourceIndex) => {
    const occurrence = order.steps[sourceIndex]!;
    const previous = order.steps[sourceIndex - 1];
    const expected = previous ? [previous.occurrenceKey] : [];
    return JSON.stringify(occurrence.predecessors) !== JSON.stringify(expected)
      || step.optional === true
      || step.repeat === true
      || typeof step.rule === 'string';
  });
  if (requiresConstraintView) {
    throw new Error(`${useCase.displayId}: unsupported EventStorming use-case path; use use-case-catalog for full precedence, participation, repetition and rule constraints. No total-order path is asserted.`);
  }

  return resolveUseCasePathSteps(useCase, blueprint);
}

function resolveUseCasePathSteps(useCase: Entity, blueprint: PathGraph): UseCasePathStep[] {
  const byId = new Map(blueprint.entities.map((entity) => [entity.id, entity]));
  const queues = stepTargets(useCase, blueprint);
  const steps: UseCasePathStep[] = [];
  const projections = new Map(
    scenarioStepsOf(useCase).filter(({ witness }) => witness.field === 'main_scenario')
      .map(projection => [projection.witness.index, projection]),
  );
  const rawScenario = useCase.data?.main_scenario;
  const rows = Array.isArray(rawScenario) ? rawScenario : [];
  rows.forEach((value, position) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return;
    const step: ScenarioStep = value;
    const projection = projections.get(position);
    const effective: EffectiveStepFacts = projection?.effective ?? {};
    const evidence = projection?.sourceOccurrence
      ? { witness: projection.witness, sourceOccurrence: projection.sourceOccurrence }
      : projection?.diagnostic ? { witness: projection.witness, diagnostic: projection.diagnostic } : {};
    let named = false;
    // The step's own label, exactly as the model states it; a step with none gets no key rather
    // than one built from its place in the list, which would move whenever a step is inserted.
    const label = typeof step.step === 'number' || (typeof step.step === 'string' && step.step.trim())
      ? String(step.step).trim()
      : '';
    const stepId = typeof (step as Record<string, unknown>).id === 'string' ? String((step as Record<string, unknown>).id) : label;
    const keyed = { ...evidence, ...(stepId ? { stepKey: `${useCase.displayId}/${stepId}` } : {}) };
    for (const field of STEP_FIELDS) {
      const fact = field === 'actor' ? undefined : effective[EFFECTIVE_FIELD[field]];
      const ref = fact?.ref ?? (projection?.diagnostic && field !== 'actor' ? undefined : step[field]);
      if (typeof ref !== 'string' || ref.length === 0) continue;
      // The schema's own rule, which the edge builder enforces too: a step's `actor` is read only
      // where the step names no operation, whose `initiated_by` already says who performs it.
      if (field === 'actor' && (effective.operation || (!projection?.diagnostic && typeof step.operation === 'string' && step.operation.length > 0))) continue;
      named = true;
      const target = projection && field !== 'actor' ? fact?.entityId
        : queues.get(`${STEP_RELATION[field]}|${String(step.step ?? '')}`)?.shift();
      const entity = target ? byId.get(target) : undefined;
      const entryType = field === 'actor' ? 'actor' : field === 'operation' ? undefined : 'read_model';
      if (entity && entity.type !== MISSING_TYPE) {
        steps.push({ name: ref, resolved: true, resolvedEntityId: entity.id, position, ...(entryType ? { entryType } : {}), ...keyed });
      } else {
        steps.push({ name: ref, resolved: false, position, ...keyed });
      }
    }
    if (!named) {
      const action = typeof step.action === 'string' && step.action.trim() ? step.action.trim() : `Step ${String(step.step ?? position + 1)}`;
      steps.push({ name: action, resolved: false, position, ...keyed });
    }
  });
  return steps;
}

/**
 * A use case in the shape a story builder reads a process in: a title, an id, the actor that starts
 * it, its slice and its steps. The entity keeps its own id, type and file, so a pin to the use case
 * and a link to its document resolve exactly as they would for the use case itself.
 *
 * `implementation` is carried exactly as the use case states it, untrimmed and of whatever type it
 * has: whether the path is practised yet. Only `undefined` and `null` mean "states none" and get no
 * key, so an unstated path draws exactly as it did before the field existed. The value is not
 * checked here: the consumer that reads it rejects one outside the vocabulary, and a value dropped
 * or trimmed here would reach that check already looking valid.
 */
export function useCaseAsStory(useCase: Entity, blueprint: PathGraph): Entity {
  const data = (useCase.data ?? {}) as {
    name?: unknown;
    primary_actor?: unknown;
    tracker_ref?: unknown;
    implementation?: unknown;
  };
  const title = typeof data.name === 'string' && data.name.trim() ? data.name.trim() : useCase.displayId;
  const primaryActor = typeof data.primary_actor === 'string' && data.primary_actor ? data.primary_actor : undefined;
  const implementation = data.implementation;
  return {
    ...useCase,
    data: {
      title,
      id: useCase.displayId,
      ...(primaryActor ? { initiated_by: [primaryActor] } : {}),
      scope: sliceOf(useCase) || undefined,
      operationsDetail: useCasePathSteps(useCase, blueprint),
      ...(typeof data.tracker_ref === 'string' && data.tracker_ref.trim() ? { tracker_ref: data.tracker_ref.trim() } : {}),
      ...(implementation !== undefined && implementation !== null ? { implementation } : {}),
    },
  };
}

/**
 * The entities a use-case path in this slice names from another one, for the per-slice narrowing:
 * what the steps of a use case drawn as a path resolve to, of the three kinds a path draws.
 */
export function useCasePathTargets(useCase: Entity, blueprint: PathGraph, validateOrder = true): string[] {
  const steps = validateOrder ? useCasePathSteps(useCase, blueprint) : resolveUseCasePathSteps(useCase, blueprint);
  return steps
    .filter((step) => step.resolved && step.resolvedEntityId && step.entryType !== 'actor')
    .map((step) => step.resolvedEntityId as string);
}

/** What a use-case path leaves out, per use case: the alternative flows it does not draw. */
export interface UseCasePathOmission {
  /** The use case's id as its author writes it. */
  ref: string;
  alternativeFlows: number;
}

export function useCasePathOmissions(blueprint: PathGraph): UseCasePathOmission[] {
  return useCasePathEntities(blueprint).map((useCase) => {
    const data = (useCase.data ?? {}) as { alternative_flows?: unknown; extensions?: unknown };
    const flows = data.alternative_flows ?? data.extensions;
    return { ref: useCase.displayId, alternativeFlows: Array.isArray(flows) ? flows.length : 0 };
  });
}
