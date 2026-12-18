// @ts-check

import { detectSchemaType } from "./schema-types.mjs";

const COMPONENT_EDGE_KEYS = ["contains", "depends_on", "supersedes"];

/** @typedef {Map<string, string[]>} Adjacency */
/** @typedef {{ file: string, message: string }} GraphError */

/**
 * Iterative DFS postorder. The explicit stack also handles chains longer than the JS call stack.
 * @param {Adjacency} graph
 * @param {string[]} roots
 * @param {Set<string>} visited
 */
function postorder(graph, roots, visited) {
  const order = [];
  for (const root of roots) {
    if (visited.has(root)) continue;
    visited.add(root);
    const stack = [{ id: root, children: (graph.get(root) ?? []).values() }];
    while (stack.length > 0) {
      const frame = stack[stack.length - 1];
      const next = frame.children.next();
      if (next.done) {
        order.push(frame.id);
        stack.pop();
        continue;
      }
      if (visited.has(next.value)) continue;
      visited.add(next.value);
      stack.push({ id: next.value, children: (graph.get(next.value) ?? []).values() });
    }
  }
  return order;
}

/** @param {Adjacency} graph */
function cyclicRegions(graph) {
  const reverse = new Map([...graph.keys()].map((id) => [id, /** @type {string[]} */ ([])]));
  for (const [source, targets] of graph) {
    for (const target of targets) {
      reverse.get(target)?.push(source);
    }
  }
  // Descending finish order, on the reversed graph, visits exactly one strongly connected
  // component per unvisited root. Self-links are reported separately at their own fields.
  const finishOrder = postorder(graph, [...graph.keys()], new Set()).reverse();
  const visited = new Set();
  const regions = [];
  for (const root of finishOrder) {
    if (visited.has(root)) continue;
    const region = postorder(reverse, [root], visited);
    if (region.length > 1) regions.push(region.sort());
  }
  return regions.sort(([left], [right]) => left.localeCompare(right, "en"));
}

/**
 * Find a shortest directed ring through the lowest member, using sorted neighbors to break ties.
 * @param {Adjacency} graph
 * @param {string[]} region
 */
function cycleWitness(graph, region) {
  const start = region[0];
  const members = new Set(region);
  const queue = [start];
  const previous = new Map();
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const source = queue[cursor];
    for (const target of graph.get(source) ?? []) {
      if (!members.has(target)) continue;
      if (target === start) {
        const ring = [start];
        for (let member = source; member !== start; member = previous.get(member)) {
          ring.push(member);
        }
        ring.push(start);
        return ring.reverse();
      }
      if (previous.has(target)) continue;
      previous.set(target, source);
      queue.push(target);
    }
  }
  throw new Error("A cyclic visual component region must have a ring through its first member");
}

/**
 * @param {import("./cross-references.mjs").ModelDocument[]} documents
 * @param {(id: string) => boolean} isUnambiguous
 * @returns {GraphError[]}
 */
export function visualComponentGraphErrors(documents, isUnambiguous) {
  /** @type {Map<string, Map<string, { file: string, location: string }>>} */
  const containment = new Map();
  /** @type {GraphError[]} */
  const errors = [];
  for (const { relFile, data } of documents) {
    if (detectSchemaType(relFile) !== "interactions") continue;
    const components = /** @type {{ visual_components?: unknown } | null} */ (data)?.visual_components;
    if (!Array.isArray(components)) continue;
    components.forEach((component, componentIndex) => {
      const id = component?.id;
      if (typeof id !== "string") return;
      const children = new Map();
      if (isUnambiguous(id)) containment.set(id, children);
      for (const key of COMPONENT_EDGE_KEYS) {
        const targets = component[key];
        if (!Array.isArray(targets)) continue;
        targets.forEach((target, targetIndex) => {
          if (typeof target !== "string") return;
          const location = `${relFile}.visual_components.[${componentIndex}].${key}[${targetIndex}]`;
          if (target === id) {
            errors.push({ file: relFile, message: `'${id}' declares an edge to itself at ${location}` });
          } else if (key === "contains" && !children.has(target)) {
            children.set(target, { file: relFile, location });
          }
        });
      }
    });
  }

  errors.sort((left, right) => left.message.localeCompare(right.message, "en"));
  const graph = new Map([...containment].map(([id, children]) => [
    id,
    [...children.keys()].filter((child) => containment.has(child)).sort(),
  ]));
  for (const region of cyclicRegions(graph)) {
    const ring = cycleWitness(graph, region);
    const source = containment.get(ring[0])?.get(ring[1]);
    if (source) {
      errors.push({ file: source.file, message: `Visual component containment cycle: ${ring.join(" -> ")} at ${source.location}` });
    }
  }
  return errors;
}
