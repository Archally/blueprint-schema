import { indexDeclarations, resolveReference } from '../validator/core/ref-resolve.mjs';

const cache = new WeakMap();
const healthy = { ok: true };
const items = (value) => Array.isArray(value) ? value : [];
const nameOf = (state) => typeof state === 'string' ? state : state?.name;
const declaredId = (entity) => entity.data?.id ?? entity.displayId;
const label = (entity) => declaredId(entity) ?? entity.id;

function typedDeclarations(entities, type) {
  return indexDeclarations(entities.filter((entity) => entity.type === type)
    .map((entity) => ({ id: declaredId(entity), handle: entity.id })));
}

function vocabulary(entries) {
  const states = new Map();
  for (const [index, entry] of items(entries).entries()) {
    const name = nameOf(entry);
    if (typeof name !== 'string' || name.length === 0 || states.has(name)) return undefined;
    states.set(name, index);
  }
  return states.size > 0 ? states : undefined;
}

/** Resolve authored owners and concept-specific vocabularies before testing membership or edges. */
export function lifecycleFacts(model) {
  const cached = cache.get(model);
  if (cached) return cached;

  const entities = new Map(model.entities.map((entity) => [entity.id, entity]));
  const concepts = typedDeclarations(model.entities, 'Concept');
  const transitions = typedDeclarations(model.entities, 'TransitionRule');
  const enumerations = typedDeclarations(model.entities, 'Enumeration');
  function resolve(index, reference) {
    const resolved = resolveReference(index, reference);
    return resolved.status === 'resolved' ? entities.get(resolved.handle) : undefined;
  }

  /** @type {Map<string, {
   * states: Map<string, number>,
   * statePath: string,
   * initial: unknown,
   * terminals: Set<string>,
   * edges: Array<{id: string, from: string, to: string}>,
   * enumerationId?: string
   * }>} */
  const lifecycles = new Map();
  for (const concept of model.entities) {
    if (concept.type !== 'Concept') continue;
    const binding = concept.data?.lifecycle_enumeration_ref;
    const enumeration = resolve(enumerations, binding);
    const entries = binding === undefined ? concept.data?.states : enumeration?.data?.values;
    const states = vocabulary(entries);
    if (!states) continue;
    lifecycles.set(concept.id, {
      states,
      ...(enumeration ? { enumerationId: enumeration.id } : {}),
      statePath: enumeration ? `lifecycle_enumeration_ref (${label(enumeration)}.values)` : 'states',
      initial: concept.data?.initial_state,
      terminals: new Set(items(concept.data?.terminal_states).filter((name) => states.has(name))),
      edges: [],
    });
  }

  const owners = new Map();
  const validEdges = new Set();
  for (const transition of model.entities) {
    if (transition.type !== 'TransitionRule') continue;
    const owner = resolve(concepts, transition.data?.concept);
    if (!owner) continue;
    owners.set(transition.id, owner);
    const lifecycle = lifecycles.get(owner.id);
    const { from, to } = transition.data;
    if (!lifecycle?.states.has(from) || !lifecycle.states.has(to)) continue;
    lifecycle.edges.push({ id: transition.id, from, to });
    validEdges.add(transition.id);
  }

  const resolveTransition = (reference) => resolve(transitions, reference);
  const facts = { lifecycles, owners, validEdges, resolveTransition };
  cache.set(model, facts);
  return facts;
}

function result(problems) {
  return problems.length ? { ok: false, context: { problems: problems.join('. ') } } : healthy;
}

function missingName(states, name, path) {
  return typeof name === 'string' && !states.has(name)
    ? [`${path} names unknown lifecycle state ${JSON.stringify(name)}`] : [];
}

export function lifecycleUnknownInitialState(model, subject) {
  const lifecycle = lifecycleFacts(model).lifecycles.get(subject.id);
  return lifecycle ? result(missingName(lifecycle.states, lifecycle.initial, 'initial_state')) : healthy;
}

export function lifecycleUnknownTerminalState(model, subject) {
  const lifecycle = lifecycleFacts(model).lifecycles.get(subject.id);
  if (!lifecycle) return healthy;
  return result(items(subject.data.terminal_states).flatMap((name, index) =>
    missingName(lifecycle.states, name, `terminal_states[${index}]`)));
}

function transitionEndpoint(model, subject, field) {
  const { owners, lifecycles } = lifecycleFacts(model);
  const owner = owners.get(subject.id);
  const lifecycle = lifecycles.get(owner?.id);
  if (!lifecycle) return healthy;
  return result(missingName(lifecycle.states, subject.data[field], field)
    .map((problem) => `${problem} on ${label(owner)}`));
}

export function lifecycleUnknownTransitionFrom(model, subject) {
  return transitionEndpoint(model, subject, 'from');
}

export function lifecycleUnknownTransitionTo(model, subject) {
  return transitionEndpoint(model, subject, 'to');
}

function statesAbsentFrom(lifecycle, present, detail) {
  return result([...lifecycle.states].filter(([name]) => !present.has(name))
    .map(([name, index]) => `${lifecycle.statePath}[${index}] ${JSON.stringify(name)} ${detail}`));
}

export function lifecycleUnreachableState(model, subject) {
  const lifecycle = lifecycleFacts(model).lifecycles.get(subject.id);
  if (!lifecycle?.states.has(lifecycle.initial)) return healthy;
  const successors = new Map();
  for (const { from, to } of lifecycle.edges) {
    const targets = successors.get(from) ?? [];
    targets.push(to);
    successors.set(from, targets);
  }

  const reachable = new Set([lifecycle.initial]);
  for (const state of reachable) {
    for (const to of successors.get(state) ?? []) reachable.add(to);
  }
  return statesAbsentFrom(lifecycle, reachable, `is unreachable from initial_state ${JSON.stringify(lifecycle.initial)}`);
}

export function lifecycleIsolatedState(model, subject) {
  const lifecycle = lifecycleFacts(model).lifecycles.get(subject.id);
  if (!lifecycle) return healthy;
  const incident = new Set(lifecycle.edges.flatMap(({ from, to }) => [from, to]));
  return statesAbsentFrom(lifecycle, incident, 'has no valid incident transition');
}

export function lifecycleOutgoingTerminal(model, subject) {
  const { owners, lifecycles, validEdges } = lifecycleFacts(model);
  if (!validEdges.has(subject.id)) return healthy;
  const owner = owners.get(subject.id);
  const { from } = subject.data;
  return lifecycles.get(owner.id).terminals.has(from)
    ? result([`from names terminal state ${JSON.stringify(from)} on ${label(owner)}`]) : healthy;
}

export function lifecycleTransitionWrongOwner(model, subject) {
  const { owners, resolveTransition } = lifecycleFacts(model);
  const problems = [];
  for (const [index, reference] of items(subject.data?.transition_rules).entries()) {
    const transition = resolveTransition(reference);
    const owner = owners.get(transition?.id);
    if (!owner || owner.id === subject.id) continue;
    problems.push(`transition_rules[${index}] lists ${reference}, which belongs to ${label(owner)}`);
  }
  return result(problems);
}
