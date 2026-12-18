import { statSync } from 'node:fs';
import { stronglyConnectedComponents } from './goal-requires-cycle.mjs';

// The canonical pack and the published pack have different paths to the same built graph helpers.
const builderURLs = [
  new URL('../model-builder/dist/', import.meta.url),
  new URL('../../model-builder/dist/', import.meta.url),
];
const builderURL = builderURLs.find(url =>
  statSync(new URL('model/relationTypes.js', url), { throwIfNoEntry: false })?.isFile()
);
if (!builderURL) {
  throw new Error('Build the Blueprint model-builder before loading visual component rules.');
}
const { RELATION_TYPE } = await import(new URL('model/relationTypes.js', builderURL).href);
const { ENTITY_TYPE } = await import(new URL('model/entityTypes.js', builderURL).href);
const { entitySliceOf, writtenFileOf } = await import(
  new URL('migration/changes/placeAsWritten.js', builderURL).href
);

const cache = new WeakMap();

function addTarget(index, source, target) {
  const targets = index.get(source) ?? new Set();
  targets.add(target);
  index.set(source, targets);
}

// Reversing this traversal gives the competency query: component, containing components, screens.
function collectPlacements(directPlacements, containment) {
  const screensByComponent = new Map();
  for (const [screen, placedComponents] of directPlacements) {
    const visited = new Set(placedComponents);
    const pending = [...placedComponents];
    while (pending.length > 0) {
      const component = pending.pop();
      addTarget(screensByComponent, component, screen);
      for (const child of containment.get(component) ?? []) {
        if (visited.has(child)) continue;
        visited.add(child);
        pending.push(child);
      }
    }
  }
  return screensByComponent;
}

function indexGraph(model) {
  const cached = cache.get(model);
  if (cached) return cached;

  const entities = new Map(model.entities.map(entity => [entity.id, entity]));
  const scope = new Map(model.entities
    .filter(entity => writtenFileOf(entity))
    .map(entity => [entity.id, entitySliceOf(entity)]));
  const containment = new Map();
  const dependencies = new Map();
  const directPlacements = new Map();
  const actionScreens = new Map();
  const actionComponents = new Map();
  for (const { source, target, type } of model.relations) {
    const sourceType = entities.get(source)?.type;
    const targetType = entities.get(target)?.type;
    if (sourceType === ENTITY_TYPE.VisualComponent && targetType === ENTITY_TYPE.VisualComponent) {
      if (type === RELATION_TYPE.VisualComponentContains) addTarget(containment, source, target);
      if (type === RELATION_TYPE.VisualComponentDependsOn) addTarget(dependencies, source, target);
    }
    if (type === RELATION_TYPE.ScreenUsesComponent && sourceType === ENTITY_TYPE.Screen && targetType === ENTITY_TYPE.VisualComponent) {
      addTarget(directPlacements, source, target);
    }
    if (sourceType === ENTITY_TYPE.UIAction) {
      if (type === RELATION_TYPE.ActionOnScreen && targetType === ENTITY_TYPE.Screen) actionScreens.set(source, target);
      if (type === RELATION_TYPE.ActionInComponent && targetType === ENTITY_TYPE.VisualComponent) actionComponents.set(source, target);
    }
  }

  const label = id => entities.get(id)?.data.id ?? entities.get(id)?.displayId ?? id;
  const byLabel = (left, right) => String(label(left)).localeCompare(String(label(right)), 'en') || left.localeCompare(right, 'en');
  const list = ids => [...ids].sort(byLabel).map(label).join(', ');
  const adjacency = new Map([...dependencies].map(([source, targets]) => [source, [...targets]]));
  const cycles = new Map();
  for (const region of stronglyConnectedComponents([...adjacency.keys()], adjacency)) {
    if (region.length < 2) continue;
    const members = region.sort(byLabel);
    cycles.set(members[0], list(members));
  }

  const indexed = {
    scope, containment, dependencies, cycles, actionScreens, actionComponents, label, list,
    screensByComponent: collectPlacements(directPlacements, containment),
  };
  cache.set(model, indexed);
  return indexed;
}

export function visualComponentDependsOnCycle(model, subject) {
  const members = indexGraph(model).cycles.get(subject.id);
  return members ? { ok: false, context: { members } } : { ok: true };
}

export function actionComponentNotOnScreen(model, subject) {
  const { actionScreens, actionComponents, screensByComponent, label } = indexGraph(model);
  const component = actionComponents.get(subject.id);
  const screen = actionScreens.get(subject.id);
  if (!screen || !component || screensByComponent.get(component)?.has(screen)) return { ok: true };
  return { ok: false, context: { component: label(component), screen: label(screen) } };
}

export function rootComponentUsesSliceComponent(model, subject) {
  const { scope, containment, dependencies, list } = indexGraph(model);
  if (scope.get(subject.id) !== null) return { ok: true };
  const targets = new Set([
    ...(containment.get(subject.id) ?? []),
    ...(dependencies.get(subject.id) ?? []),
  ]);
  const sliceTargets = [...targets].filter(target => typeof scope.get(target) === 'string');
  return sliceTargets.length ? { ok: false, context: { targets: list(sliceTargets) } } : { ok: true };
}

export function visualComponentUnplaced(model, subject) {
  const { screensByComponent } = indexGraph(model);
  return { ok: subject.data.implementation === 'to-be' || screensByComponent.has(subject.id) };
}

export function visualComponentContainsAndDepends(model, subject) {
  const { containment, dependencies, list } = indexGraph(model);
  const required = dependencies.get(subject.id);
  const overlap = [...(containment.get(subject.id) ?? [])].filter(target => required?.has(target));
  return overlap.length ? { ok: false, context: { targets: list(overlap) } } : { ok: true };
}

export function visualComponentPromotionCandidate(model, subject) {
  const { scope, screensByComponent } = indexGraph(model);
  const ownerSlice = scope.get(subject.id);
  if (typeof ownerSlice !== 'string') return { ok: true };
  const slices = new Set();
  for (const screen of screensByComponent.get(subject.id) ?? []) {
    const screenSlice = scope.get(screen);
    if (typeof screenSlice === 'string' && screenSlice !== ownerSlice) slices.add(screenSlice);
  }
  return slices.size >= 2
    ? { ok: false, context: { slices: [...slices].sort().join(', ') } }
    : { ok: true };
}
