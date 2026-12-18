import { retainOccurrenceScope } from '../../activityOccurrences.js';
import type { Entity } from '../../model/types.js';
import type { ParsedBlueprintDocument, DocumentsBySchemaType } from '../../model/types.js';
import { getSchemaTypeFromPath } from './id.js';
import { annotateOwnershipDefaults, resolveSchemaLine, type ServedSchemaLine } from './ownershipDefaults.js';
import { annotateDomainDefaults } from './domainDefaults.js';
import { annotateSystemDefaults } from './systemDefaults.js';
import { extractConcepts } from './concepts.js';
import { extractRules } from './rules.js';
import { extractDomain, inheritContextMessageTraits } from './domain.js';
import { extractArch } from './arch.js';
import { extractMotivation } from './motivation.js';
import { extractDecisions } from './decisions.js';
import { extractTestCases } from './testCases.js';
import { extractStory, inheritProcessDescribes } from './story.js';
import { extractOrg } from './org.js';
import { extractUI } from './ui.js';
import { extractModels } from './models.js';
import { extractCapability } from './capability.js';
import { extractQuality } from './quality.js';
import { extractRoadmap } from './roadmap.js';
import { extractValueStream } from './valueStream.js';
import { extractLeverage } from './leverage.js';
import { extractRg } from './rg.js';
import { extractInfrastructure } from './infrastructure.js';
import { extractDynamics } from './dynamics.js';
import { extractProducts, annotateProductResolution } from './products.js';
import { annotateBindingAmbiguities } from './bindingAmbiguities.js';
import { annotateResponseOutcomes } from '../relations/responseModel.js';
import { extractDomains } from './domains.js';
import { extractChangeStreams } from './changeStreams.js';
import { extractMigrations } from './migrations.js';

/** An extractor reads one document; the model's schema line is passed to those whose reading depends on it. */
const EXTRACTORS: Record<string, (doc: ParsedBlueprintDocument, line: ServedSchemaLine) => Entity[]> = {
  blueprint: doc => [...extractDomains(doc), ...extractProducts(doc), ...extractChangeStreams(doc)],
  concepts: extractConcepts,
  rules: extractRules,
  domain: extractDomain,
  arch: extractArch,
  motivation: extractMotivation,
  decisions: extractDecisions,
  'test-cases': extractTestCases,
  capability: extractCapability,
  quality: extractQuality,
  story: extractStory,
  dynamics: extractDynamics,
  models: extractModels,
  rg: extractRg,
  infrastructure: extractInfrastructure,
  org: extractOrg,
  organization: extractOrg,
  ui: extractUI,
  interactions: extractUI,
  // One extractor, both documents: `migrations.yaml` holds an array, `*.migration.yaml` a single
  // object, and the extractor reads whichever the document carries.
  migration: extractMigrations,
  migrations: extractMigrations,
  roadmap: extractRoadmap,
  'value-stream': extractValueStream,
  leverage: extractLeverage,
};

/**
 * Extract all entities from documents pre-grouped by schema type.
 * All documents of the same schema type are processed together.
 *
 * Each document is annotated with its file-level defaults first (`owned_by`, `system_ref`,
 * `domain_ref`), so an entity that inherits one carries it the way an entity that declares one does.
 * The annotation runs here rather than at each stack's call site because a per-stack call site is
 * how two stacks come to disagree about what a model states.
 *
 * The documents passed in are never written. Each one is annotated and extracted as the builder's
 * own copy, so the inherited markers reach `entity.data` and not the caller's documents, and nothing
 * done later to an entity's data - a party fold, a derived classification - reaches them either. A
 * caller can therefore validate, digest or re-serialise its documents after a build and see what
 * was parsed.
 *
 * The model's schema line is read once, from the `schemaVersion` of the root `blueprint.yaml`, and
 * decides which containers a file-level `owned_by` reaches (see `resolveSchemaLine`).
 */
export function extractAllEntities(documentsByType: DocumentsBySchemaType): Entity[] {
  const line = resolveSchemaLine(declaredSchemaVersion(documentsByType));
  const entities: Entity[] = [];
  for (const [schemaType, docs] of Object.entries(documentsByType)) {
    const extract = EXTRACTORS[schemaType];
    if (!extract) continue;
    for (const doc of docs) {
      const own = ownCopy(doc);
      annotateOwnershipDefaults(own, line);
      annotateSystemDefaults(own);
      annotateDomainDefaults(own);
      entities.push(...retainOccurrenceScope(extract(own, line), own));
    }
  }
  inheritContextMessageTraits(entities, documentsByType);
  inheritProcessDescribes(entities, documentsByType);
  annotateProductResolution(entities, documentsByType);
  annotateBindingAmbiguities(entities);
  annotateResponseOutcomes(entities);
  return entities;
}

/**
 * The builder's own copy of a document: the same wrapper, with data that shares no node with the
 * caller's. The annotators write into the document they are handed, and two extractors hand a node
 * to `entity.data` by reference, so a copy taken here is what keeps both away from the caller.
 */
function ownCopy(doc: ParsedBlueprintDocument): ParsedBlueprintDocument {
  return { ...doc, data: structuredClone(doc.data) };
}

/** The first non-empty `schemaVersion` a root `blueprint.yaml` declares, if any. */
function declaredSchemaVersion(documentsByType: DocumentsBySchemaType): string | undefined {
  for (const document of documentsByType.blueprint ?? []) {
    const value = (document.data as { schemaVersion?: unknown } | undefined)?.schemaVersion;
    if (typeof value === 'string' && value.trim() !== '') return value.trim();
  }
  return undefined;
}

/**
 * Extract entities from a single document based on its schema type (from file path).
 * Convenience wrapper; prefer extractAllEntities for grouped processing.
 *
 * A single document carries no root `blueprint.yaml`, so its model's `schemaVersion` may be passed
 * in; without one the document is read under the newest served line, as an omitted `schemaVersion`
 * is. The document passed in is never written, as with `extractAllEntities`.
 */
export function extractEntitiesFromDocument(
  doc: ParsedBlueprintDocument,
  schemaVersion?: string,
): Entity[] {
  const schemaType = getSchemaTypeFromPath(doc.filePath);
  if (!schemaType || schemaType === 'blueprint') return [];
  const extract = EXTRACTORS[schemaType];
  if (!extract) return [];
  const own = ownCopy(doc);
  const line = resolveSchemaLine(schemaVersion);
  annotateOwnershipDefaults(own, line);
  annotateSystemDefaults(own);
  annotateDomainDefaults(own);
  return retainOccurrenceScope(extract(own, line), own);
}

export { extractConcepts } from './concepts.js';
export { extractRules } from './rules.js';
export { extractDomain } from './domain.js';
export { extractArch } from './arch.js';
export { extractMotivation } from './motivation.js';
export { extractDecisions } from './decisions.js';
export { extractTestCases } from './testCases.js';
export { extractStory } from './story.js';
export type { OperationDetail } from './story.js';
export { extractOrg } from './org.js';
export { extractUI } from './ui.js';
export { extractModels } from './models.js';
export { extractCapability } from './capability.js';
export { extractQuality } from './quality.js';
export { extractRoadmap } from './roadmap.js';
export { extractValueStream } from './valueStream.js';
export { extractLeverage } from './leverage.js';
export { extractRg } from './rg.js';
export { extractInfrastructure } from './infrastructure.js';
export { extractDynamics } from './dynamics.js';
export { extractDomains } from './domains.js';
export { makeInternalId, getSchemaTypeFromPath } from './id.js';
