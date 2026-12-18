import type { Entity, Relation } from '../../model/types.js';
import { ENTITY_TYPE } from '../../model/entityTypes.js';
import { RELATION_TYPE } from '../../model/relationTypes.js';
import { compareInverseBounds, containmentIsQualified, interpretConceptMultiplicity } from '../../conceptMultiplicity.js';
import { entityDomain, resolveOrPlaceholder } from './resolver.js';
import { buildOperationKeyIndex, resolveOperationRefOrPlaceholder } from './operationRef.js';

function occurrenceOf(entity: Entity, path: string, declaration: Record<string, unknown>) {
  const { predicate, cardinality, subject_cardinality } = declaration;
  const origin = {
    ...(entity.fileOrigin !== undefined ? { file: entity.fileOrigin } : {}),
    declaration_id: entity.displayId,
    path,
  };
  return {
    origin,
    predicate,
    ...(cardinality != null ? { cardinality } : {}),
    ...(subject_cardinality != null ? { subject_cardinality } : {}),
    multiplicity: interpretConceptMultiplicity(cardinality, subject_cardinality),
  };
}

type ConceptOccurrence = ReturnType<typeof occurrenceOf> & {
  inverse?: ReturnType<typeof occurrenceOf>['origin'];
  effectiveBounds?: Pick<ReturnType<typeof interpretConceptMultiplicity>, 'source' | 'target'>;
};

interface ContainmentCandidate {
  source: string;
  target: string;
  qualified: boolean;
  occurrence: ConceptOccurrence;
}

function canCombine(candidate: ContainmentCandidate): boolean {
  const { multiplicity } = candidate.occurrence;
  return !candidate.qualified
    && !multiplicity.unsupportedCardinality
    && !multiplicity.unsupportedSubject
    && !multiplicity.contradictorySubject;
}

function combineContainment(candidates: Map<string, ContainmentCandidate[]>): void {
  for (const rows of candidates.values()) {
    if (rows.length !== 2) {
      continue;
    }
    const contains = rows.find(({ occurrence }) => occurrence.predicate === 'contains');
    const partOf = rows.find(({ occurrence }) => occurrence.predicate === 'part-of');
    if (
      !contains
      || !partOf
      || contains.source !== partOf.target
      || !canCombine(contains)
      || !canCombine(partOf)
    ) {
      continue;
    }
    const { source, target, sourceDisagrees, targetDisagrees } = compareInverseBounds(
      contains.occurrence.multiplicity, partOf.occurrence.multiplicity,
    );
    if (
      sourceDisagrees
      || targetDisagrees
    ) {
      continue;
    }
    contains.occurrence.effectiveBounds = { source, target };
    partOf.occurrence.effectiveBounds = { source: target, target: source };
    contains.occurrence.inverse = partOf.occurrence.origin;
    partOf.occurrence.inverse = contains.occurrence.origin;
  }
}

function edgeData(occurrence: ConceptOccurrence, occurrences: ConceptOccurrence[]): Record<string, unknown> {
  const { cardinality, subject_cardinality } = occurrence;
  return {
    ...(cardinality != null ? { cardinality } : {}),
    ...(subject_cardinality != null ? { subject_cardinality } : {}),
    occurrences,
  };
}

/**
 * Extract relations from concept-layer entities:
 * - Concept.relationships[] → relationship (concept → concept)
 * - Concept.transition_rules[] → transition_rules (concept → TransitionRule)
 * - Actor.interactions[] → interaction (actor → concept/operation)
 * - Association.subject → Association.object → association (concept → concept)
 */
export function extractConceptRelations(
  entities: Entity[],
  placeholders: Map<string, Entity>
): Relation[] {
  const relations: Relation[] = [];
  // buildRelations keeps the first edge for a shared ID. Every contender sees the full occurrence list.
  const occurrencesById = new Map<string, ConceptOccurrence[]>();
  const containment = new Map<string, ContainmentCandidate[]>();
  const conceptIds = new Set(entities.filter(entity => entity.type === ENTITY_TYPE.Concept).map(entity => entity.id));
  const operationKeyIndex = buildOperationKeyIndex(entities);

  for (const entity of entities) {
    const domain = entityDomain(entity);
    const data = entity.data as Record<string, unknown> | undefined;
    if (!data) {
      continue;
    }

    if (entity.type === ENTITY_TYPE.Concept) {
      // Concept.relationships[]: owned relationships to other concepts
      const relationships = data.relationships as Array<Record<string, unknown>> | undefined;
      if (Array.isArray(relationships)) {
        for (const [index, declaration] of relationships.entries()) {
          const objectRef = declaration?.object as string | undefined;
          if (!objectRef) {
            continue;
          }
          const targetId = resolveOrPlaceholder(objectRef, domain, entities, placeholders);
          const id = `${entity.id}--${RELATION_TYPE.Relationship}--${targetId}`;
          const occurrence: ConceptOccurrence = occurrenceOf(
            entity, `concepts[id=${encodeURIComponent(entity.displayId)}].relationships[${index}]`, declaration,
          );
          const occurrences = occurrencesById.get(id) ?? [];
          occurrences.push(occurrence);
          occurrencesById.set(id, occurrences);
          relations.push({
            id,
            source_entity_id: entity.id,
            target_entity_id: targetId,
            type: RELATION_TYPE.Relationship,
            predicate: declaration.predicate as string | undefined,
            data: edgeData(occurrence, occurrences),
            origin_ref: occurrence.origin,
          });
          if (
            conceptIds.has(targetId)
            && entity.id !== targetId
            && (declaration.predicate === 'contains' || declaration.predicate === 'part-of')
          ) {
            const key = JSON.stringify([entity.id, targetId].sort());
            const candidates = containment.get(key) ?? [];
            candidates.push({
              source: entity.id, target: targetId, qualified: containmentIsQualified(declaration), occurrence,
            });
            containment.set(key, candidates);
          }
        }
      }

      // Concept.transition_rules[]: refs to transition rules governing this concept's lifecycle
      const transitionRules = data.transition_rules as string[] | undefined;
      if (Array.isArray(transitionRules)) {
        for (const ref of transitionRules) {
          if (
            typeof ref !== 'string'
            || !ref
          ) {
            continue;
          }
          const targetId = resolveOrPlaceholder(ref, domain, entities, placeholders);
          relations.push({
            id: `${entity.id}--${RELATION_TYPE.TransitionRules}--${targetId}`,
            source_entity_id: entity.id,
            target_entity_id: targetId,
            type: RELATION_TYPE.TransitionRules,
          });
        }
      }
    }

    if (entity.type === ENTITY_TYPE.Actor) {
      // Actor.interactions[]: what concepts/operations this actor interacts with
      const interactions = data.interactions as Array<Record<string, unknown>> | undefined;
      if (Array.isArray(interactions)) {
        for (const interaction of interactions) {
          const targetRef = interaction.target as string | undefined;
          if (!targetRef) {
            continue;
          }
          const targetId = resolveOperationRefOrPlaceholder(targetRef, domain, entities, placeholders, operationKeyIndex);
          relations.push({
            id: `${entity.id}--${RELATION_TYPE.Interaction}--${targetId}`,
            source_entity_id: entity.id,
            target_entity_id: targetId,
            type: RELATION_TYPE.Interaction,
            predicate: interaction.verb as string | undefined,
          });
        }
      }
    }

    if (entity.type === ENTITY_TYPE.Association) {
      // Association: named cross-concept relationship with explicit subject and object
      const subjectRef = data.subject as string | undefined;
      const objectRef = data.object as string | undefined;
      if (
        subjectRef
        && objectRef
      ) {
        const occurrence = occurrenceOf(entity, `associations[id=${encodeURIComponent(entity.displayId)}]`, data);
        const sourceConceptId = resolveOrPlaceholder(subjectRef, domain, entities, placeholders);
        const targetConceptId = resolveOrPlaceholder(objectRef, domain, entities, placeholders);
        relations.push({
          // Concept extraction copies the written data.id verbatim to displayId. Entity.id
          // includes file placement, so it cannot identify a declaration across file moves.
          id: entity.displayId,
          source_entity_id: sourceConceptId,
          target_entity_id: targetConceptId,
          type: RELATION_TYPE.Association,
          predicate: data.predicate as string | undefined,
          data: edgeData(occurrence, [occurrence]),
          origin_ref: occurrence.origin,
        });
      }
    }
  }

  combineContainment(containment);
  return relations;
}
