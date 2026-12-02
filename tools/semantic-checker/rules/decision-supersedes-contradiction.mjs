/**
 * A decision that replaces itself, or two decisions that replace each other.
 *
 * Mutual replacement is read from the built `decision_supersedes` edges, which the model builder
 * draws once per resolved pair whichever end stated it. A decision naming itself draws no edge, so
 * it is read from the decision's own lists: a reference is the id it names as an exact string.
 */

const SUPERSEDES = 'decision_supersedes';
const byCodeUnit = (left, right) => (left < right ? -1 : left > right ? 1 : 0);
const cache = new WeakMap();

function replacementEdges(model) {
  const cached = cache.get(model);
  if (cached) return cached;
  const edges = new Set();
  for (const relation of model.relations ?? []) {
    if (relation.type !== SUPERSEDES) continue;
    edges.add(`${relation.source}\u0000${relation.target}`);
  }
  const byId = new Map((model.entities ?? []).map((entity) => [entity.id, entity]));
  const result = { edges, byId };
  cache.set(model, result);
  return result;
}

const declaredId = (entity) => entity?.displayId ?? entity?.data?.id ?? entity?.id;

export function decisionSupersedesContradiction(model, subject) {
  if (!subject || subject.type !== 'Decision') return { ok: true };
  const own = declaredId(subject);
  const details = [];
  const links = subject.data?.links;
  for (const field of ['supersedes', 'superseded_by']) {
    const list = links && Array.isArray(links[field]) ? links[field] : [];
    if (list.includes(own)) details.push(`${own} names itself in links.${field}`);
  }
  const { edges, byId } = replacementEdges(model);
  const partners = [];
  for (const key of edges) {
    const [source, target] = key.split('\u0000');
    if (source !== subject.id || target === subject.id) continue;
    if (!edges.has(`${target}\u0000${source}`)) continue;
    const partner = declaredId(byId.get(target));
    if (byCodeUnit(String(own), String(partner)) < 0) partners.push(partner);
  }
  for (const partner of partners.sort(byCodeUnit)) details.push(`${own} and ${partner} each replace the other`);
  if (details.length === 0) return { ok: true };
  return { ok: false, context: { detail: details.join('; ') } };
}
