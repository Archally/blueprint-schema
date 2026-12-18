import { capabilityName, capabilityParentIndex } from './capability-parentage.mjs';

/** @type {WeakMap<object, Map<string, number>>} */
const cache = new WeakMap();

/**
 * Depth starts at one. Only a uniquely placed chain with a known root carries a depth.
 * @param {Parameters<typeof capabilityParentIndex>[0]} model
 */
export function capabilityDepths(model) {
  const cached = cache.get(model);
  if (cached) return cached;
  const { byHandle, parents, children, uncertain } = capabilityParentIndex(model);
  const depths = new Map();
  const queue = [...byHandle.keys()].filter(handle => !parents.has(handle) && !uncertain.has(handle));
  for (const root of queue) depths.set(root, 1);
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const parent = queue[cursor];
    for (const child of children.get(parent) ?? []) {
      if (uncertain.has(child) || parents.get(child)?.size !== 1 || depths.has(child)) continue;
      depths.set(child, depths.get(parent) + 1);
      queue.push(child);
    }
  }
  cache.set(model, depths);
  return depths;
}

/**
 * @param {Parameters<typeof capabilityParentIndex>[0]} model
 * @param {Parameters<typeof capabilityName>[0]} subject
 */
export function capabilityLevelDisagrees(model, subject) {
  const depth = capabilityDepths(model).get(subject.id);
  const level = subject.data?.level;
  if (depth === undefined || !Number.isInteger(level) || level === depth) return { ok: true };
  return { ok: false, context: { capability: capabilityName(subject), level, depth } };
}
