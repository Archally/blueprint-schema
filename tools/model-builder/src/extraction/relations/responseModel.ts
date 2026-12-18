import type { Entity, Relation } from '../../model/types.js';
import { ENTITY_TYPE } from '../../model/entityTypes.js';
import { RELATION_TYPE } from '../../model/relationTypes.js';
import { entityDomain } from './resolver.js';
import { resolveModelRefOrPlaceholder } from './modelRef.js';

const SUCCESS_STATUS_PATTERN = /^2(?:\d{2}|XX|xx)$/;

function hasErrorReference(response: Record<string, unknown>): boolean {
  const errorReference = response.error;
  if (typeof errorReference === 'string') {
    return errorReference.trim() !== '';
  }
  return Boolean(errorReference);
}

function readResponseCode(response: Record<string, unknown>): string {
  const rawCode = response.code;
  if (typeof rawCode === 'string') {
    return rawCode.trim();
  }
  if (typeof rawCode === 'number') {
    return String(rawCode);
  }
  return '';
}

function readDeclaredOutcome(response: Record<string, unknown>): string | undefined {
  const rawOutcome = response.type;
  if (typeof rawOutcome !== 'string') {
    return undefined;
  }
  const trimmed = rawOutcome.trim();
  if (trimmed === '') {
    return undefined;
  }
  return trimmed;
}

function isEligibleSuccessResponse(
  response: Record<string, unknown>,
  code: string,
  declaredOutcome: string | undefined,
): boolean {
  if (hasErrorReference(response)) {
    return false;
  }
  if (declaredOutcome === 'failure' || declaredOutcome === 'error') {
    return false;
  }
  if (declaredOutcome === 'success') {
    return true;
  }
  if (declaredOutcome !== undefined) {
    return false;
  }
  return SUCCESS_STATUS_PATTERN.test(code);
}

/** Classify a declared response, including bodyless responses and HTTP status classes. */
export function responseIsSuccess(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const response = raw as Record<string, unknown>;
  return isEligibleSuccessResponse(response, readResponseCode(response), readDeclaredOutcome(response));
}

/** Record a declared response set whose outcomes contain no success, including bodyless responses. */
export function annotateResponseOutcomes(entities: Entity[]): void {
  for (const entity of entities) {
    if (entity.type !== ENTITY_TYPE.Operation) continue;
    const responses = entity.data?.responses;
    const lacksSuccess = Array.isArray(responses) && responses.length > 0 && !responses.some(responseIsSuccess);
    if (lacksSuccess) {
      entity.data = { ...entity.data, _responsesWithoutSuccess: true };
    } else if (entity.data && Object.hasOwn(entity.data, '_responsesWithoutSuccess')) {
      const { _responsesWithoutSuccess, ...authored } = entity.data;
      entity.data = authored;
    }
  }
}

function encodeTupleSegment(segment: string): string {
  return segment.replace(/%/g, '%25').replace(/:/g, '%3A');
}

function encodeTuple(segments: readonly string[]): string {
  return segments.map(encodeTupleSegment).join(':');
}

/**
 * Extract operation -> model relations from eligible operation `responses[].schema` entries (QRM-D1),
 * wiring the design/domain plane to the design/models plane through the shared four-form `model_ref`
 * resolver (`resolveModelRefOrPlaceholder`).
 *
 * Eligibility (QRM-D1):
 * - Exclude responses carrying an `error` reference or an explicit `failure` / `error` outcome.
 * - Accept responses declaring `type: success` regardless of code (typed application success).
 * - Otherwise require an HTTP 2xx status code (including the `2XX` / `2xx` range class).
 *
 * Declaration metadata (`code` and optional declared `outcome`) stays in `Relation.data`.
 * IDs frame the full five-tuple `(type, source, code, occurrence, target)` with `%` and `:`
 * percent-escaped before joining on `:`, and occurrence counts use the same tuple key over
 * `(code, target)`, keeping repeated targets, repeated codes and adversarial IDs collision-free
 * and deterministic across `buildRelations` and migration replay.
 */
export function extractResponseModelRelations(
  entities: Entity[],
  placeholders: Map<string, Entity>,
): Relation[] {
  const relations: Relation[] = [];
  const models = entities.filter((entity) => entity.type === ENTITY_TYPE.Models);

  for (const entity of entities) {
    if (entity.type !== ENTITY_TYPE.Operation) {
      continue;
    }
    const data = entity.data as Record<string, unknown> | undefined;
    const responses = data?.responses;
    if (!Array.isArray(responses)) {
      continue;
    }

    const domain = entityDomain(entity);
    const seenPairs = new Map<string, number>();

    for (const rawResponse of responses) {
      if (!rawResponse || typeof rawResponse !== 'object') {
        continue;
      }
      const response = rawResponse as Record<string, unknown>;
      const rawSchema = response.schema;
      if (typeof rawSchema !== 'string') {
        continue;
      }
      if (rawSchema.trim() === '') {
        continue;
      }

      const code = readResponseCode(response);
      const declaredOutcome = readDeclaredOutcome(response);
      if (!isEligibleSuccessResponse(response, code, declaredOutcome)) {
        continue;
      }

      const targetId = resolveModelRefOrPlaceholder(rawSchema, domain, entities, placeholders, models);
      const occurrenceKey = encodeTuple([code, targetId]);
      const occurrence = (seenPairs.get(occurrenceKey) ?? 0) + 1;
      seenPairs.set(occurrenceKey, occurrence);

      const relationId = encodeTuple([
        RELATION_TYPE.ResponseModel,
        entity.id,
        code,
        String(occurrence),
        targetId,
      ]);
      const relationData: Record<string, unknown> = {};
      if (code !== '') {
        relationData.code = code;
      }
      if (declaredOutcome !== undefined) {
        relationData.outcome = declaredOutcome;
      }

      relations.push({
        id: relationId,
        source_entity_id: entity.id,
        target_entity_id: targetId,
        type: RELATION_TYPE.ResponseModel,
        data: relationData,
      });
    }
  }

  return relations;
}
