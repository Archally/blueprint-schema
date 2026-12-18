import { stronglyConnectedComponents } from './goal-requires-cycle.mjs';

/** @typedef {{id: string, type: string, displayId?: string, fileOrigin?: string, term?: string, data?: Record<string, any>}} Declaration */
/** @typedef {{entities: readonly Declaration[], relations?: readonly any[]}} Model */
/** @typedef {{declarations: Declaration[], parents: Set<string>, placements: number}} Identity */

const cache = new WeakMap();

/** @param {Declaration} entity */
export function capabilityDeclaredId(entity) {
  return entity.data?.id ?? entity.displayId ?? entity.id;
}

/** @param {Declaration} entity */
export function capabilityName(entity) {
  return `${capabilityDeclaredId(entity)} (${entity.data?.name ?? entity.term ?? 'unnamed declaration'})`;
}

/** Keep all authored placements before any caller selects a drawing parent.
 * @param {Model} model
 */
export function capabilityParentIndex(model) {
  const cached = cache.get(model);
  if (cached) return cached;
  const capabilities = model.entities.filter(entity => entity.type === 'Capability');
  const byHandle = new Map(capabilities.map(entity => [entity.id, entity]));
  /** @type {Map<string, Identity>} */
  const identities = new Map();
  /** @type {Map<string, Declaration[]>} */
  const byFileAndId = new Map();
  /** @type {Map<object, Set<string>>} */
  const byObject = new Map();
  for (const entity of capabilities) {
    const id = capabilityDeclaredId(entity);
    const identity = identities.get(id) ?? { declarations: [], parents: new Set(), placements: 0 };
    identity.declarations.push(entity);
    identities.set(id, identity);
    const key = JSON.stringify([entity.fileOrigin ?? '', id]);
    const declarations = byFileAndId.get(key) ?? [];
    declarations.push(entity);
    byFileAndId.set(key, declarations);
    if (!entity.data) continue;
    add(byObject, entity.data, entity.id);
  }

  /** @type {Map<string, Set<string>>} */
  const parents = new Map();
  /** @type {Map<string, Set<string>>} */
  const children = new Map();
  const uncertain = new Set();
  /** @type {Map<string, {path: string, reference: string, status: 'ambiguous'|'unresolved'}[]>} */
  const unresolved = new Map();
  for (const parent of capabilities) {
    const entries = parent.data?.children;
    if (!Array.isArray(entries)) continue;
    for (const [position, child] of entries.entries()) {
      // Nested objects are declarations. A bare string cannot supply an authored placement.
      if (typeof child?.id !== 'string') continue;
      const declarations = byFileAndId.get(JSON.stringify([parent.fileOrigin ?? '', child.id])) ?? [];
      const matches = byObject.get(child) ?? new Set(declarations.map(entity => entity.id));
      const identity = identities.get(child.id);
      if (identity) {
        identity.parents.add(parent.id);
        identity.placements++;
      }
      if (matches.size !== 1) {
        for (const handle of matches) uncertain.add(handle);
        const issues = unresolved.get(parent.id) ?? [];
        issues.push({ path: `/children/${position}/id`, reference: child.id, status: matches.size ? 'ambiguous' : 'unresolved' });
        unresolved.set(parent.id, issues);
        continue;
      }
      const [handle] = matches;
      add(parents, handle, parent.id);
      add(children, parent.id, handle);
    }
  }

  // Some stored graphs carry typed, already-resolved parent edges as well.
  for (const relation of model.relations ?? []) {
    if (relation.type !== 'capability_child' && relation.type !== 'capability_contains') continue;
    const source = relation.source ?? relation.source_entity_id;
    const target = relation.target ?? relation.target_entity_id;
    if (!byHandle.has(source) || !byHandle.has(target)) continue;
    add(parents, target, source);
    add(children, source, target);
    identities.get(capabilityDeclaredId(byHandle.get(target))).parents.add(source);
  }

  /** @type {Map<string, {parents: Declaration[], count: number, repeated: boolean}>} */
  const conflicts = new Map();
  for (const [id, identity] of identities) {
    const count = Math.max(identity.placements, identity.declarations.length);
    const parentDeclarations = [...identity.parents].map(handle => byHandle.get(handle));
    const repeated = count > Math.max(1, parentDeclarations.length);
    if (!repeated && parentDeclarations.length < 2) continue;
    conflicts.set(id, { parents: parentDeclarations, count, repeated });
    for (const declaration of identity.declarations) uncertain.add(declaration.id);
  }
  const cycles = findParentCycles(parents);
  const result = { byHandle, identities, parents, children, conflicts, uncertain, unresolved, cycles };
  cache.set(model, result);
  return result;
}

/** @param {Map<string, Set<string>>} parents */
function findParentCycles(parents) {
  const nodes = [...parents.keys()].sort();
  const adjacency = new Map(nodes.map(handle => [handle, [...parents.get(handle)].sort()]));
  /** @type {Map<string, string[]>} */
  const cycles = new Map();
  for (const component of stronglyConnectedComponents(nodes, adjacency)) {
    const [anchor] = component.sort();
    if (component.length === 1 && !parents.get(anchor)?.has(anchor)) continue;
    cycles.set(anchor, directedWitness(anchor, adjacency, new Set(component)));
  }
  return cycles;
}

/**
 * @param {string} anchor
 * @param {Map<string, string[]>} adjacency
 * @param {Set<string>} members
 */
function directedWitness(anchor, adjacency, members) {
  const queue = [anchor];
  const previous = new Map([[anchor, undefined]]);
  for (const child of queue) {
    for (const parent of adjacency.get(child) ?? []) {
      if (parent === anchor) {
        const path = [anchor];
        for (let handle = child; handle !== undefined; handle = previous.get(handle)) path.push(handle);
        return path.reverse();
      }
      if (!members.has(parent) || previous.has(parent)) continue;
      previous.set(parent, child);
      queue.push(parent);
    }
  }
  throw new Error(`Missing directed cycle for capability ${anchor}`);
}

/**
 * @template K
 * @param {Map<K, Set<string>>} index
 * @param {K} key
 * @param {string} value
 */
function add(index, key, value) {
  const values = index.get(key) ?? new Set();
  values.add(value);
  index.set(key, values);
}

/**
 * @param {Model} model
 * @param {Declaration} subject
 */
export function capabilityParentage(model, subject) {
  const index = capabilityParentIndex(model);
  const id = capabilityDeclaredId(subject);
  const conflict = index.conflicts.get(id);
  const reasons = (index.unresolved.get(subject.id) ?? [])
    .map(issue => `${issue.path} names ${issue.reference} (${issue.status})`);
  if (conflict && index.identities.get(id)?.declarations[0] === subject) {
    if (conflict.parents.length > 1) reasons.push(`parent claims: ${conflict.parents.map(capabilityName).sort().join(', ')}`);
    if (conflict.repeated) reasons.push(`${conflict.count} declarations or nested placements`);
  }
  const cycle = index.cycles.get(subject.id);
  if (cycle) reasons.push(`parent cycle: ${cycle.map(handle => capabilityName(index.byHandle.get(handle))).join(' → ')}`);
  if (!reasons.length) return { ok: true };
  return { ok: false, context: { capability: capabilityName(subject), reasons: reasons.join('; ') } };
}
