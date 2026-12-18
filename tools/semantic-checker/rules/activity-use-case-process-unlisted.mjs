// @ts-check
/**
 * Use cases placed on an activity of a process whose `processes` does not name that process.
 *
 * An activity names the use cases whose path runs through it in `use_cases`, and the model builder
 * draws each one that resolves to a single use case as an `activity_use_case` edge from the process
 * that contains the activity, naming the activity. A use case placed there is a path of that
 * process, so its own `processes` must name it; the builder draws that list as `use_case_process`
 * edges from the use case. Both edges carry the internal ids their references resolve to, so the rule
 * compares entities rather than reference text, and the process compared is always the one
 * containing the activity, even when the activity calls a subprocess.
 *
 * A use case that names the process without being placed on any of its activities, and a process
 * that places use cases on some activities and not others, are silent. A placement that resolves to
 * no single use case draws no edge and is left to reference validation.
 *
 * The placement is read on the v2.8 line only, through the model builder's end attachments
 * (`_ends`), which the builder derives on that line only and for every process that lists
 * activities.
 *
 * One finding per process, naming each activity and use case pair, because the engine emits one
 * issue per subject and an activity is not an entity of the graph.
 */

const ACTIVITY_USE_CASE = 'activity_use_case';
const USE_CASE_PROCESS = 'use_case_process';

/** @param {unknown} value @returns {Record<string, unknown>} */
function recordOf(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? /** @type {Record<string, unknown>} */ (value) : {};
}

const cache = new WeakMap();

/**
 * Per model: the placements each process states, the processes each use case names, and the
 * declared use cases by internal id.
 *
 * @param {any} model
 */
function indexOf(model) {
  const cached = cache.get(model);
  if (cached) {
    return cached;
  }
  /** @type {Map<string, any>} */
  const useCases = new Map();
  for (const entity of model.entities ?? []) {
    if (entity.type === 'UseCase') {
      useCases.set(entity.id, entity);
    }
  }
  /** @type {Map<string, Array<{ activity: string, useCase: string }>>} */
  const placementsByProcess = new Map();
  /** @type {Map<string, Set<string>>} */
  const processesByUseCase = new Map();
  for (const relation of model.relations ?? []) {
    const source = relation.source ?? relation.source_entity_id;
    const target = relation.target ?? relation.target_entity_id;
    // Only a placement on a declared use case counts; a placeholder target is left to reference validation.
    const placesDeclaredUseCase = relation.type === ACTIVITY_USE_CASE && useCases.has(target);
    if (placesDeclaredUseCase) {
      const activity = recordOf(relation.data).activity;
      let placements = placementsByProcess.get(source);
      if (!placements) {
        placements = [];
        placementsByProcess.set(source, placements);
      }
      placements.push({ activity: typeof activity === 'string' ? activity : '?', useCase: target });
    }
    if (relation.type === USE_CASE_PROCESS) {
      let processes = processesByUseCase.get(source);
      if (!processes) {
        processes = new Set();
        processesByUseCase.set(source, processes);
      }
      processes.add(target);
    }
  }
  const index = { useCases, placementsByProcess, processesByUseCase };
  cache.set(model, index);
  return index;
}

/**
 * What a use case's own list says, for the message: the references it names, or that it names none.
 *
 * @param {any} useCase
 */
function listedProcesses(useCase) {
  const data = recordOf(useCase?.data);
  // `processes` from v2.8.10, `stories` before it: one list under two names, read as the builder reads it.
  const listed = data.processes ?? data.stories;
  const references = (Array.isArray(listed) ? listed : []).filter((reference) => typeof reference === 'string' && reference.length > 0);
  if (references.length === 0) {
    return 'which lists no processes';
  }
  return `which lists ${references.join(', ')}`;
}

/** @param {any} model @param {any} subject */
export function unbackedActivityUseCases(model, subject) {
  const data = recordOf(recordOf(subject).data);
  if (!Array.isArray(data._ends)) return [];
  const { placementsByProcess, processesByUseCase } = indexOf(model);
  const placements = placementsByProcess.get(subject.id) ?? [];
  return placements.filter((placement) => !processesByUseCase.get(placement.useCase)?.has(subject.id));
}

/**
 * @type {import('@archally/semantic-checker').CustomRuleFunction}
 */
export function activityUseCaseProcessUnlisted(model, subject) {
  const unbacked = unbackedActivityUseCases(model, subject);
  const { useCases } = indexOf(model);
  if (unbacked.length === 0) {
    return { ok: true };
  }
  const described = unbacked.map((placement) => {
    const useCase = useCases.get(placement.useCase);
    return `${placement.activity} places ${useCase?.displayId ?? placement.useCase}, ${listedProcesses(useCase)}`;
  });
  return {
    ok: false,
    context: { count: String(unbacked.length), placements: described.join('; ') },
  };
}
