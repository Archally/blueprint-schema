import { graphOccurrences } from '../../activityOccurrences.js';
import type { Entity, Relation, DocumentsBySchemaType } from '../../model/types.js';
import { RELATION_TYPE } from '../../model/relationTypes.js';
import { extractProductRelations } from './products.js';
import { extractConceptRelations } from './concepts.js';
import { extractRuleRelations } from './rules.js';
import { extractDomainRelations } from './domain.js';
import { extractPayloadModelRelations } from './payloadModel.js';
import { extractResponseModelRelations } from './responseModel.js';
import { extractDecisionRelations } from './decisions.js';
import { extractTestCaseRelations } from './testCases.js';
import {
  extractArchRelations,
  extractPackageVendorRelations,
  extractServiceDependencyRelations,
  extractServiceRunsInRelations,
  extractServiceServesContextRelations,
} from './arch.js';
import { extractArchContractRelations } from './archContracts.js';
import { extractArchDependencyRelations } from './archDependencies.js';
import { extractSystemRelations } from './systemRef.js';
import { buildStoryRelations } from './story.js';
import {
  extractOrgRelations,
  extractOrgOwnershipRelations,
  extractStaffingRelations,
  extractOrgInteractionRelations,
  extractPartyRelations,
  extractDeptParentRelations,
} from './org.js';
import { extractUIRelations } from './ui.js';
import { extractQuestionRelations } from './questions.js';
import { extractCodeRefRelations } from './codeRefs.js';
import { extractExampleValidatesRelations } from './exampleValidates.js';
import { extractUserStoryRelations } from './userStory.js';
import { extractUseCaseRelations } from './useCase.js';
import { extractRoadmapRelations } from './roadmap.js';
import { extractMotivationRelations } from './motivation.js';
import { extractInquiryRelations } from './inquiry.js';
import { extractAffectsRelations } from './affects.js';
import { extractCapabilityOperationRelations, extractCapabilityRelations } from './capability.js';
import { compareFeatureUserStories } from './featureUserStories.js';
import { extractCapabilitySupportRelations } from './capabilitySupport.js';
import { extractValueStreamRelations } from './valueStream.js';
import { extractLeverageRelations } from './leverage.js';
import { extractBccRelations } from './bcc.js';
import { extractRgRelations } from './rg.js';
import { extractInfrastructureRelations } from './infrastructure.js';
import { extractMessageChannelRelations } from './messageChannels.js';
import { applyDomainHopTier, extractMembershipRelations } from './membership.js';
import { extractDynamicsRelations } from './dynamics.js';
import { extractQualityRelations } from './quality.js';
import { extractDomainRegistryRelations } from './domains.js';
import { extractOperationDomainRelations } from './operationDomain.js';
import { extractPersonaConcernRelations } from './personaConcern.js';
import { extractCoverageRelations } from './coverage.js';
import { extractContextLanguageRelations } from './language.js';
import { extractMigrationRelations } from './migrations.js';
import { extractMigrationReachRelations } from './migrationReach.js';
import { extractContractTrafficRelations } from './contractTraffic.js';

function authoredEdgeValue(relation: Relation): string | undefined {
  if (relation.type === RELATION_TYPE.Interaction) return JSON.stringify([relation.predicate]);
  if (relation.type === RELATION_TYPE.ReactsTo) return JSON.stringify([relation.data?.policy]);
  return undefined;
}

/** Qualify IDs only when the endpoints are shared by distinct authored verbs or policies. */
function qualifyParallelEdges(relations: Relation[]): void {
  const firstValueById = new Map<string, string>();
  const parallelIds = new Set<string>();
  for (const relation of relations) {
    const value = authoredEdgeValue(relation);
    if (value === undefined) continue;
    const firstValue = firstValueById.get(relation.id);
    if (firstValue === undefined) firstValueById.set(relation.id, value);
    else if (firstValue !== value) parallelIds.add(relation.id);
  }
  for (const relation of relations) {
    if (!parallelIds.has(relation.id)) continue;
    relation.id = `${relation.id}--${encodeURIComponent(authoredEdgeValue(relation)!)}`;
  }
}

/**
 * Build all relations from the entity list.
 *
 * For unresolvable references (target entity not in the model), creates placeholder
 * "Missing" entities and relations pointing to them. Frontend renders these as gray
 * nodes ("out of scope" or "missing").
 *
 * @param entities - All entities extracted in step-03
 * @param _documentsByType - Raw motivation documents preserve authored sequence indices
 * @returns { relations, addedEntities } — caller merges addedEntities (placeholders) into
 *          the main entity list so the final model has one unified entities array.
 */
export function buildRelations(
  entities: Entity[],
  _documentsByType: DocumentsBySchemaType
): { relations: Relation[]; addedEntities: Entity[] } {
  // Shared placeholder registry: same unresolvable ref → same Missing entity
  const placeholders = new Map<string, Entity>();
  const occurrences = graphOccurrences(entities);

  // code_ref extraction produces both relations and synthetic CodeFile entities
  const { relations: codeRefRelations, codeFileEntities } = extractCodeRefRelations(entities);

  const allRelations: Relation[] = [
    ...extractProductRelations(entities, _documentsByType),
    ...extractConceptRelations(entities, placeholders),
    ...extractPersonaConcernRelations(entities, placeholders),
    ...extractRuleRelations(entities, placeholders),
    ...extractDomainRelations(entities, placeholders),
    ...extractPayloadModelRelations(entities, placeholders),
    ...extractResponseModelRelations(entities, placeholders),
    ...extractDecisionRelations(entities, placeholders),
    ...extractTestCaseRelations(entities, placeholders),
    ...extractArchRelations(entities),
    ...extractServiceDependencyRelations(entities),
    ...extractServiceRunsInRelations(entities),
    ...extractServiceServesContextRelations(entities),
    ...extractPackageVendorRelations(entities),
    ...extractArchContractRelations(entities, placeholders),
    ...extractArchDependencyRelations(entities, placeholders),
    ...extractSystemRelations(entities, placeholders),
    ...buildStoryRelations(entities, placeholders, occurrences),
    ...extractOrgRelations(entities),
    ...extractOrgOwnershipRelations(entities, placeholders),
    ...extractStaffingRelations(entities, placeholders),
    ...extractOrgInteractionRelations(entities, placeholders),
    ...extractPartyRelations(entities, placeholders),
    ...extractDeptParentRelations(entities, placeholders),
    ...extractUIRelations(entities, placeholders),
    ...extractQuestionRelations(entities, placeholders),
    ...extractExampleValidatesRelations(entities, placeholders),
    ...extractUserStoryRelations(entities, placeholders),
    ...extractUseCaseRelations(entities, placeholders, occurrences),
    ...extractRoadmapRelations(entities, placeholders),
    ...extractMotivationRelations(entities, placeholders, _documentsByType.motivation ?? []),
    ...extractInquiryRelations(entities, placeholders),
    ...extractAffectsRelations(entities, placeholders),
    ...extractCapabilityRelations(entities, placeholders),
    ...extractValueStreamRelations(entities, placeholders),
    ...extractLeverageRelations(entities, placeholders),
    ...extractBccRelations(entities, placeholders),
    ...extractRgRelations(entities),
    ...extractInfrastructureRelations(entities),
    ...extractMessageChannelRelations(entities),
    ...extractMembershipRelations(entities),
    ...extractDynamicsRelations(entities, placeholders),
    ...extractQualityRelations(entities, placeholders),
    ...extractDomainRegistryRelations(entities, placeholders),
    ...extractOperationDomainRelations(entities, placeholders),
    ...extractMigrationRelations(entities),
    ...codeRefRelations,
  ];

  qualifyParallelEdges(allRelations);
  // Deduplicate by relation id (guards against identical refs in same collection)
  const seen = new Set<string>();
  const direct = allRelations.filter((r) => {
    if (seen.has(r.id)) return false;
    seen.add(r.id);
    return true;
  });

  // TIER 2 completes `handled_by` before anything reads it. The domain hop joins
  // `operation_in_domain` with `context_realizes_domain`, so it belongs here rather than in the
  // binder, which sees documents and not edges - and it has to run BEFORE coverage, because
  // coverage reads the finished binding and a half-tiered one would credit the fallback for
  // operations the domain hop owns.
  const bound = applyDomainHopTier(entities, direct);
  for (const r of bound) seen.add(r.id);

  // Which operations realize a capability joins `realized_in` with the finished `handled_by` and
  // `operation_in_domain`, after the domain hop; which processes and use cases support a capability
  // joins those edges with `process_orders_operation` and `use_case_operation`, so it runs after them.
  const capabilityOperations = extractCapabilityOperationRelations(entities, bound, placeholders);
  const featureStories = compareFeatureUserStories(entities, [...bound, ...capabilityOperations]);
  const capabilitySupport = extractCapabilitySupportRelations(entities, [...bound, ...capabilityOperations]);

  // A SECOND PASS, over the edges the first one produced rather than over documents. Coverage is a
  // join of `handled_by` and `operation_in_domain`, so it cannot be computed beside them; deriving
  // it from the raw refs again would introduce a second matching rule for one question.
  const derived = [
    ...extractCoverageRelations(entities, bound),
    ...extractContractTrafficRelations(entities, bound),
    // A context's language joins the finished `handled_by` and `scoped_to` with `materializes` and
    // `question_about`, so it belongs to this pass for the same reason coverage does.
    ...extractContextLanguageRelations(entities, bound),
    ...capabilityOperations,
    ...featureStories.relations,
    ...capabilitySupport,
  ].filter((r) => {
    if (seen.has(r.id)) return false;
    seen.add(r.id);
    return true;
  });

  // A migration's reach reads the finished membership: `handled_by` after the domain hop, `scoped_to`,
  // `contains` and the derived `context_uses_concept`, so it runs once both passes are done.
  const migrationDocuments = new Map<string, Record<string, unknown>>();
  for (const document of _documentsByType.migration ?? []) {
    if (!document.filePath || !document.data || typeof document.data !== 'object') continue;
    migrationDocuments.set(document.filePath, document.data as Record<string, unknown>);
  }
  const reach = extractMigrationReachRelations(entities, [...bound, ...derived], migrationDocuments).filter((r) => {
    if (seen.has(r.id)) return false;
    seen.add(r.id);
    return true;
  });

  const relations = [...bound, ...derived, ...reach];

  return {
    relations,
    addedEntities: [...Array.from(placeholders.values()), ...codeFileEntities],
  };
}
