import { occurrenceLookup } from './process-occurrences.mjs';
import { processRouteInput } from './process-route-input.mjs';

const cache = new WeakMap();

function callGraph(model) {
  const cached = cache.get(model);
  if (cached) return cached;
  const calls = new Map();
  const callers = new Map();
  for (const process of model.entities ?? []) {
    if (process.type !== 'Process') continue;
    const lookup = occurrenceLookup(model, process, 'Process');
    for (const activity of processRouteInput(process.data ?? {}).activities) {
      if (activity.status !== 'resolved') continue;
      const reference = activity.data.calls_subprocess;
      const target = lookup(reference);
      if (!target) continue;
      const entries = calls.get(process.id) ?? [];
      entries.push({ target: target.handle, reference, activity });
      calls.set(process.id, entries);
      const incoming = callers.get(target.handle) ?? new Set();
      incoming.add(process.id);
      callers.set(target.handle, incoming);
    }
  }

  const graph = { calls, callers };
  cache.set(model, graph);
  return graph;
}

/** Immediate call targets that can reach their caller again. Callers is the reverse call index. */
export function recursiveCallTargets(callers, subjectId, targets) {
  const reachesSubject = new Set([subjectId]);
  for (const id of reachesSubject) {
    for (const caller of callers.get(id) ?? []) reachesSubject.add(caller);
  }
  return new Set(targets.filter((target) => reachesSubject.has(target)));
}

/** @type {import('@archally/semantic-checker').CustomRuleFunction} */
export function subprocessRecursion(model, subject) {
  const { calls, callers } = callGraph(model);
  const own = calls.get(subject.id);
  if (!own) return { ok: true };
  const recursive = recursiveCallTargets(callers, subject.id, own.map(({ target }) => target));
  const cycle = own.filter(({ target }) => recursive.has(target));
  const places = cycle.map(({ activity, reference }) => `${activity.path}.calls_subprocess (${activity.id}) → ${reference}`);
  return places.length ? { ok: false, context: { calls: places.join(', ') } } : { ok: true };
}
