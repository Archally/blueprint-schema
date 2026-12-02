import type { Entity, Relation } from '../../model/types.js';
import { ENTITY_TYPE } from '../../model/entityTypes.js';
import { RELATION_TYPE } from '../../model/relationTypes.js';
import { entityDomain, resolveOrPlaceholder, resolveRefDetailed } from './resolver.js';
import { resolveModelRefOrPlaceholder } from './modelRef.js';
import { resolveDecisionSupersession, type DecisionSupersession } from './decisionSupersession.js';

const MOTIVATION_GROUPS: ReadonlyArray<{ key: string; predicate: string }> = [
  { key: 'goals', predicate: 'goal' },
  { key: 'risks', predicate: 'risk' },
  { key: 'assumptions', predicate: 'assumption' },
  { key: 'trade_offs', predicate: 'trade_off' },
  { key: 'questions', predicate: 'question' },
  { key: 'inquiries', predicate: 'inquiry' },
];

/**
 * `declared_impact.direct.*` - the ref TYPE differs by group, so the resolution does too.
 *
 * `models[]` is a `model_ref`, which `metamodel.schema.yaml` documents in four forms: typed id,
 * bare component name, JSON Pointer and file-relative JSON Pointer. It therefore resolves through
 * `modelRef.ts`, the one place those forms are implemented. The others are typed ids and
 * resolve by id.
 *
 * `processes` is the v2.8 key for business processes; `stories` is the key schema lines before
 * v2.8 accept for the same targets, so a model on an earlier line keeps its edges.
 */
const IMPACT_GROUPS: ReadonlyArray<{ key: string; predicate: string; modelRef?: true; type?: string }> = [
  { key: 'concepts', predicate: 'concept' },
  { key: 'rules', predicate: 'rule' },
  { key: 'operations', predicate: 'operation' },
  { key: 'tests', predicate: 'test' },
  { key: 'models', predicate: 'model', modelRef: true },
  { key: 'stories', predicate: 'story' },
  { key: 'processes', predicate: 'process' },
  { key: 'bounded_contexts', predicate: 'bounded_context' },
  { key: 'services', predicate: 'service' },
  // v2.8.84: a third-party package (PKG###), declared in an arch `packages:` list. Resolved against
  // packages only, so a ref naming no package is a placeholder, never an edge to another type.
  { key: 'packages', predicate: 'package', type: ENTITY_TYPE.Package },
  { key: 'infrastructure', predicate: 'infrastructure' },
  { key: 'environments', predicate: 'environment' },
];

const IMPACT_UI_GROUPS: ReadonlyArray<{ key: string; predicate: string }> = [
  { key: 'screens', predicate: 'screen' },
  { key: 'actions', predicate: 'ui_action' },
  { key: 'navigation', predicate: 'ui_navigation' },
];

/**
 * Which decision replaces which in this set of entities, by the shared computation
 * (`decisionSupersession.ts`): every resolved pair once with the end that stated it, each decision's
 * effective links in both directions keyed by entity id, and the entries no reading can satisfy.
 *
 * A reference resolves among Decision entities only, by its exact string. The answer describes the
 * entities it is given, so a migrated state answers for that state. Nothing is written back into an
 * entity: the authored lists stay as written in `data.links`.
 */
export function decisionSupersessionOf(entities: readonly Entity[]): DecisionSupersession {
  const decisions = entities.filter((entity) => entity.type === ENTITY_TYPE.Decision);
  return resolveDecisionSupersession(
    decisions.map((decision) => {
      const links = (decision.data as { links?: Record<string, unknown> } | undefined)?.links;
      return {
        handle: decision.id,
        id: decision.displayId,
        supersedes: links?.supersedes,
        superseded_by: links?.superseded_by,
      };
    }),
    (reference) => resolveRefDetailed(reference, decisions),
  );
}

/**
 * One `decision_supersedes` edge per resolved pair, from the newer decision to the older one.
 * `data.provenance` names the end that stated it (`supersedes`, `superseded_by` or `both`) and
 * `data.supersedes` / `data.superseded_by` hold the spellings each end wrote. A self-link and an
 * entry naming no single decision draw no edge.
 */
export function extractDecisionSupersessionRelations(entities: readonly Entity[]): Relation[] {
  return decisionSupersessionOf(entities).pairs.map((pair) => ({
    id: `${pair.newer}--${RELATION_TYPE.DecisionSupersedes}--${pair.older}`,
    source_entity_id: pair.newer,
    target_entity_id: pair.older,
    type: RELATION_TYPE.DecisionSupersedes,
    data: { provenance: pair.provenance, supersedes: [...pair.supersedes], superseded_by: [...pair.superseded_by] },
  }));
}

/**
 * Extract relations from decision entities:
 * - Decision.motivation_refs.{goals,risks,assumptions,trade_offs,questions,inquiries}[] → motivation_refs
 * - Decision.capability_refs[] → capability_refs
 * - Decision.declared_impact.direct.{concepts,rules,operations,tests,models,stories,processes,bounded_contexts,services,packages,infrastructure,environments}[] → declared_impact
 * - Decision.declared_impact.direct.ui.{screens,actions,navigation}[] → declared_impact
 * - Decision.links.supersedes[] and links.superseded_by[] → decision_supersedes, one edge per pair
 */
export function extractDecisionRelations(
  entities: Entity[],
  placeholders: Map<string, Entity>
): Relation[] {
  const relations: Relation[] = [];
  const byType = new Map<string, Entity[]>();
  const pool = (type: string | undefined): Entity[] => {
    if (!type) return entities;
    let typed = byType.get(type);
    if (!typed) byType.set(type, typed = entities.filter(entity => entity.type === type));
    return typed;
  };

  for (const entity of entities) {
    if (entity.type !== ENTITY_TYPE.Decision) continue;

    const domain = entityDomain(entity);
    const data = entity.data as Record<string, unknown> | undefined;
    if (!data) continue;

    // Participant roles are separate from ownership and from stakeholder signoff evidence.
    const participants = data.participants as Record<string, unknown> | undefined;
    const participantPool = entities.filter(candidate => candidate.type === ENTITY_TYPE.Actor || candidate.type === ENTITY_TYPE.Team);
    for (const role of ['decision_makers', 'consulted', 'informed']) {
      const references = participants?.[role];
      if (!Array.isArray(references)) {
        continue;
      }
      for (const reference of new Set(references)) {
        if (typeof reference !== 'string' || !reference) {
          continue;
        }
        const targetId = resolveOrPlaceholder(reference, domain, participantPool, placeholders);
        relations.push({
          id: `${entity.id}--${RELATION_TYPE.DecisionParticipant}--${role}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type: RELATION_TYPE.DecisionParticipant,
          predicate: role,
        });
      }
    }

    // motivation_refs: { goals[], risks[], assumptions[], trade_offs[] }
    const motivationRefs = data.motivation_refs as Record<string, unknown> | undefined;
    if (motivationRefs && typeof motivationRefs === 'object') {
      for (const { key, predicate } of MOTIVATION_GROUPS) {
        const refs = (motivationRefs as Record<string, unknown>)[key];
        if (!Array.isArray(refs)) continue;
        for (const ref of refs) {
          if (typeof ref !== 'string' || !ref) continue;
          const targetId = resolveOrPlaceholder(ref, domain, entities, placeholders);
          relations.push({
            id: `${entity.id}--${RELATION_TYPE.MotivationRefs}--${predicate}--${targetId}`,
            source_entity_id: entity.id,
            target_entity_id: targetId,
            type: RELATION_TYPE.MotivationRefs,
            predicate,
          });
        }
      }
    }

    // capability_refs[]: plain capability ref strings
    const capabilityRefs = data.capability_refs as string[] | undefined;
    if (Array.isArray(capabilityRefs)) {
      for (const ref of capabilityRefs) {
        if (typeof ref !== 'string' || !ref) continue;
        const targetId = resolveOrPlaceholder(ref, domain, entities, placeholders);
        relations.push({
          id: `${entity.id}--${RELATION_TYPE.CapabilityRefs}--${targetId}`,
          source_entity_id: entity.id,
          target_entity_id: targetId,
          type: RELATION_TYPE.CapabilityRefs,
        });
      }
    }

    // declared_impact.direct.{concepts,rules,operations,tests,models,stories,processes}[]
    const declaredImpact = data.declared_impact as Record<string, unknown> | undefined;
    const direct = declaredImpact?.direct as Record<string, unknown> | undefined;
    if (direct && typeof direct === 'object') {
      for (const { key, predicate, modelRef, type } of IMPACT_GROUPS) {
        const refs = (direct as Record<string, unknown>)[key];
        if (!Array.isArray(refs)) continue;
        for (const ref of refs) {
          if (typeof ref !== 'string' || !ref) continue;
          const targetId = modelRef
            ? resolveModelRefOrPlaceholder(ref, domain, entities, placeholders)
            : resolveOrPlaceholder(ref, domain, pool(type), placeholders);
          relations.push({
            id: `${entity.id}--${RELATION_TYPE.DeclaredImpact}--${predicate}--${targetId}`,
            source_entity_id: entity.id,
            target_entity_id: targetId,
            type: RELATION_TYPE.DeclaredImpact,
            predicate,
          });
        }
      }

      // declared_impact.direct.ui.{screens,actions,navigation}[]
      const ui = direct.ui as Record<string, unknown> | undefined;
      if (ui && typeof ui === 'object') {
        for (const { key, predicate } of IMPACT_UI_GROUPS) {
          const refs = (ui as Record<string, unknown>)[key];
          if (!Array.isArray(refs)) continue;
          for (const ref of refs) {
            if (typeof ref !== 'string' || !ref) continue;
            const targetId = resolveOrPlaceholder(ref, domain, entities, placeholders);
            relations.push({
              id: `${entity.id}--${RELATION_TYPE.DeclaredImpact}--${predicate}--${targetId}`,
              source_entity_id: entity.id,
              target_entity_id: targetId,
              type: RELATION_TYPE.DeclaredImpact,
              predicate,
            });
          }
        }
      }
    }
  }

  relations.push(...extractDecisionSupersessionRelations(entities));
  return relations;
}
