import { contractCounterpartTransportMismatch } from './contract-counterpart-transport-mismatch.mjs';
import { receivedWithoutPublisher, sentEventWithoutReceiver } from './received-without-publisher.mjs';

const checks = /** @type {const} */ ([
  ['contract-counterpart-transport-mismatch', contractCounterpartTransportMismatch],
  ['received-without-publisher', receivedWithoutPublisher],
  ['sent-event-without-receiver', sentEventWithoutReceiver],
]);

/**
 * Read the same operation verdicts over a complete graph for scoped architecture consumers.
 * @param {{entities: readonly {id: string, type: string, data?: Record<string, unknown> | null}[],
 * relations: readonly {type: string, source_entity_id: string, target_entity_id: string, data?: unknown}[]}} graph
 */
export function contractOperationFindings(graph) {
  const model = {
    entities: graph.entities,
    relations: graph.relations.map(edge => ({
      type: edge.type, source: edge.source_entity_id, target: edge.target_entity_id, data: edge.data,
    })),
  };
  /** @type {Map<string, typeof graph.entities[number] | null>} */
  const operations = new Map();
  for (const entity of graph.entities) {
    const id = entity.data?.id;
    if (entity.type !== 'Operation' || typeof id !== 'string') continue;
    operations.set(id, operations.has(id) ? null : entity);
  }
  const evaluated = [];
  const findings = [];
  for (const [operation, subject] of operations) {
    if (!subject) continue;
    evaluated.push(operation);
    for (const [rule, check] of checks) {
      if (!check(model, subject).ok) findings.push({ rule, operation });
    }
  }
  return { evaluated: evaluated.sort(), findings: findings.sort(
    (left, right) => left.operation.localeCompare(right.operation, 'en') || left.rule.localeCompare(right.rule, 'en')) };
}
