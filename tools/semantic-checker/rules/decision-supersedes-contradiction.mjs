import { stronglyConnectedComponents } from './goal-requires-cycle.mjs';

const SUPERSEDES = 'decision_supersedes';
const byCodeUnit = (left, right) => (left < right ? -1 : left > right ? 1 : 0);
const cache = new WeakMap();
const declaredId = (entity) => entity?.displayId ?? entity?.data?.id ?? entity?.id;

function replacementContradictions(model) {
  const cached = cache.get(model);
  if (cached) return cached;
  const byId = new Map((model.entities ?? []).filter(({ type }) => type === 'Decision')
    .map((entity) => [entity.id, entity]));
  const label = (handle) => declaredId(byId.get(handle));
  const order = (left, right) => byCodeUnit(label(left), label(right)) || byCodeUnit(left, right);
  const outgoing = new Map();
  for (const { type, source, target } of model.relations ?? []) {
    if (type !== SUPERSEDES || source === target || !byId.has(source) || !byId.has(target)) continue;
    const targets = outgoing.get(source) ?? new Set();
    targets.add(target);
    outgoing.set(source, targets);
  }

  const details = new Map();
  for (const [source, targets] of outgoing) {
    const partners = [...targets].filter((target) => outgoing.get(target)?.has(source) && order(source, target) < 0);
    if (partners.length === 0) continue;
    details.set(source, partners.sort(order).map((target) => `${label(source)} and ${label(target)} each replace the other`));
  }
  const adjacency = new Map([...outgoing].map(([source, targets]) => [source, [...targets]]));
  for (const component of stronglyConnectedComponents([...outgoing.keys()], adjacency)) {
    if (component.length < 3) continue;
    const members = component.sort(order);
    const first = members[0];
    const previous = details.get(first) ?? [];
    details.set(first, [...previous,
      `circular links.supersedes / links.superseded_by among ${members.map(label).join(', ')}`]);
  }
  cache.set(model, details);
  return details;
}

export function decisionSupersedesContradiction(model, subject) {
  if (subject?.type !== 'Decision') return { ok: true };
  const own = declaredId(subject);
  const details = [];
  // The graph omits self-links. Inspect the authored lists for these two fields.
  for (const field of ['supersedes', 'superseded_by']) {
    const list = subject.data?.links?.[field];
    if (Array.isArray(list) && list.includes(own)) details.push(`${own} names itself in links.${field}`);
  }
  details.push(...(replacementContradictions(model).get(subject.id) ?? []));
  if (details.length === 0) return { ok: true };
  return { ok: false, context: { detail: details.join('; ') } };
}
