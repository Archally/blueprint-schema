const unranked = new Set(['shared-kernel', 'partnership', 'separate-ways']);

/** @typedef {{ from: string, to: string, relationship?: string | null, direction?: string | null, importsOnly?: boolean, derived?: boolean }} PolicyEdge */

/** @param {PolicyEdge} edge */
export function policyDownstreamOf(edge) {
  if (edge.importsOnly || unranked.has(edge.relationship ?? '')) return null;
  if (edge.derived) return edge.from;
  if (edge.direction === 'downstream') return edge.from;
  if (edge.direction === 'upstream') return edge.to;
  return null;
}

/**
 * The eligible edge indices for a reacting context, in the supplied edge order.
 * @param {string} reactor
 * @param {string} trigger
 * @param {readonly PolicyEdge[]} edges
 * @returns {{ hosts: number[], reason: 'points-the-other-way' | 'no-edge' | null }}
 */
export function policyHostsOf(reactor, trigger, edges) {
  const downstream = [];
  const neither = [];
  let found = false;
  for (const [index, edge] of edges.entries()) {
    if (edge.relationship === 'separate-ways') continue;
    if (!((edge.from === reactor && edge.to === trigger) || (edge.from === trigger && edge.to === reactor))) continue;
    found = true;
    const end = policyDownstreamOf(edge);
    if (end === reactor) downstream.push(index);
    if (end === null) neither.push(index);
  }
  if (downstream.length) return { hosts: downstream, reason: null };
  if (neither.length) return { hosts: neither, reason: null };
  return { hosts: [], reason: found ? 'points-the-other-way' : 'no-edge' };
}
