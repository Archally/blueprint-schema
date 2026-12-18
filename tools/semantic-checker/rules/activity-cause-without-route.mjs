import { causalEdges } from './activity-steps-causal-edges.mjs';
import { activityOperations, operationLookup } from './process-occurrences.mjs';
import { processRouteInput } from './process-route-input.mjs';
import { traverseProcessRoutes } from './process-route-traversal.mjs';

const cache = new WeakMap();

function declaredCausality(model) {
  const cached = cache.get(model);
  if (cached) return cached;
  const operations = new Set((model.entities ?? []).filter(({ type }) => type === 'Operation').map(({ id }) => id));
  const relations = (model.relations ?? []).filter((relation) =>
    operations.has(relation.source ?? relation.source_entity_id)
      && operations.has(relation.target ?? relation.target_entity_id));
  const result = causalEdges({ relations });
  cache.set(model, result);
  return result;
}

/** Causal pairs with no provable route between any of their activity occurrences. */
export function activityCausesWithoutRoutes(model, subject) {
  const input = processRouteInput(subject.data ?? {});
  if (!input.starts.some(({ status }) => status === 'resolved')) return [];

  const operations = new Map();
  const lookup = operationLookup(model, subject);
  for (const activity of input.activities) {
    if (activity.status !== 'resolved') continue;
    for (const { operation } of activityOperations(activity, lookup)) {
      const occurrences = operations.get(operation) ?? new Set();
      occurrences.add(activity.id);
      operations.set(operation, occurrences);
    }
  }

  const walks = new Map();
  function routesFrom(id) {
    if (!walks.has(id)) {
      const start = { status: 'resolved', target: { id } };
      walks.set(id, traverseProcessRoutes({ ...input, starts: [start] }));
    }
    return walks.get(id);
  }

  const routes = [];
  const { forward } = declaredCausality(model);
  for (const [producer, from] of operations) {
    for (const [consumer, to] of operations) {
      if (producer === consumer || !forward(producer.handle, consumer.handle)) continue;
      const couldReach = [...from].some((id) => {
        const { reached, complete } = routesFrom(id);
        return !complete || [...to].some((target) => reached.has(target));
      });
      if (!couldReach) routes.push({
        producer: producer.id, consumer: consumer.id, from: [...from], to: [...to],
      });
    }
  }
  return routes;
}

/** @type {import('@archally/semantic-checker').CustomRuleFunction} */
export function activityCauseWithoutRoute(model, subject) {
  const routes = activityCausesWithoutRoutes(model, subject);
  const labels = routes.map(({ producer, consumer, from, to }) =>
    `${producer} (${from.join(', ')}) → ${consumer} (${to.join(', ')})`);
  return labels.length ? { ok: false, context: { routes: labels.join('. ') } } : { ok: true };
}
