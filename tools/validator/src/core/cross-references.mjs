// @ts-check
/**
 * Cross-reference integrity over a whole model, as structured findings.
 *
 * One implementation, consumed by every validator surface: the standalone validator renders these
 * findings as its "Cross-Reference Errors", and the model server renders the same findings into
 * its validation report, so `bp validate` and MCP `get_validation` cannot disagree about whether
 * a reference resolves. Each surface decides how to word a finding; none decides what one is.
 *
 * Six classes. A MISSING reference names an id nothing declares. A DUPLICATE id is declared
 * twice in the space it is unique in (see `idSpaceOf`), except a party, which is re-declared by
 * design across arch slices and the org layer, and an id a change program's payload describes,
 * which is not a declaration at all. A
 * PARENT CYCLE is a `parent` chain that never terminates - every id in it resolves, so the walk
 * above cannot see it. A SELF EDGE is a relation naming its own declarer - it resolves too, and
 * relates nothing. An ENVELOPE CONFLICT is a service nested under one party whose `system_ref`
 * names another - both resolve, and the two statements of which system the service is a component
 * of contradict each other. A RETIRED BAND is an id spelled with a band the schema line still
 * accepts and no longer wants; it resolves, and it stops resolving one line from now.
 */

import { retiredBandOf, rebanded, outOfBandFinding } from "./id-bands.mjs";
import { indexDeclarations, resolveReference, slicePrefixOf, suggestDeclaredIds } from "./ref-resolve.mjs";
import { goalRelationFindings } from "./goal-relations.mjs";
import { decisionSupersessionFindings } from "./decision-supersession-findings.mjs";
import { decisionOptionWarnings, isTransitionOutcomeReference, transitionOutcomeWarnings } from "./governance-outcomes.mjs";
import { occurrenceConformance } from "./activity-occurrences.mjs";
import { contextDependencyFindings } from "./context-dependencies.mjs";
import { conceptCardinalityFindings } from "./concept-cardinality.mjs";
import { conceptMappingWarnings, isConceptPropertyMapReference } from "./concept-mapping.mjs";
import { needBindingWarnings } from "./need-bindings.mjs";
import { operationSecurityWarnings } from "./operation-security.mjs";
import { serviceRunsInFindings } from "./service-runs-in.mjs";
import { idSliceWarnings } from "./id-slice.mjs";
import { migrationPlacementFindings } from "./migration-placement.mjs";
import { readMigrationBodies } from "./migration-body-references.mjs";
import { migrationInquiryFindings } from "./migration-inquiries.mjs";
import { declaredGoals, isMigrationGoalReference } from "./migration-goals.mjs";
import { indexReferenceCatalogs } from "./reference-catalogs.mjs";
import { detectSchemaType, FILENAME_TO_SCHEMA } from "./schema-types.mjs";
import { decisionDeclarations, migrationDeclarations } from "./decision-migration-declarations.mjs";
import { visualComponentGraphErrors } from "./visual-component-graph.mjs";
import {
  defaultTrackerWarnings, duplicateKeyedDeclarations, enumerationStateWarnings, folderScopeOf,
  indexKeyedDeclarations, keyedDeclarationsFor, keyedReferenceWarning, multipleVisionWarnings, operationIdKindWarnings,
  reservedBandWarnings, ruleCategoryPrefixWarnings, useCaseBranchWarnings,
} from "./declaration-integrity.mjs";
import {
  collectIds,
  collectDecisionRelatedRefs,
  collectParentEdges,
  collectRefs,
  collectSelfEdges,
  collectEnvelopeConflicts,
  decisionLinkPatterns,
  findParentCycles,
  isPartyRedeclaration,
} from "./references.mjs";

/**
 * The part of a document that declares ids, for the duplicate check.
 *
 * A change program (`<name>.migration.yaml`) declares one id, its own under `migration:`. Its
 * `changes` block describes entities as they are before and after the change and declares none of
 * them - a split names its source id in `before` and again in `after`, and the entity itself lives in
 * the model - so that block takes no part in duplicate detection. Its ids still resolve a reference,
 * because a program may name the entity its own payload introduces. The type is read from the file
 * name, the one fact every surface passes.
 *
 * @param {string} relFile
 * @param {unknown} data
 */
function declarationsOf(relFile, data) {
  if (detectSchemaType(relFile) !== "migration" || !data || typeof data !== "object" || Array.isArray(data)) return data;
  const { changes: _payload, ...declared } = /** @type {Record<string, unknown>} */ (data);
  return declared;
}

function decisionLinkError(index, { value, loc }) {
  const match = resolveReference(index, value);
  if (match.status === "resolved") return null;
  if (match.status === "ambiguous") {
    return `Ambiguous reference '${value}' at ${loc}: declared in ${match.handles.join(", ")}`;
  }

  if (slicePrefixOf(value) === null) {
    const candidates = suggestDeclaredIds(index.byId.keys(), value);
    if (candidates.length > 1) {
      return `Ambiguous reference '${value}' at ${loc}: candidates ${candidates.join(", ")}`;
    }
    if (candidates.length === 1) {
      const [canonicalId] = candidates;
      const candidate = resolveReference(index, canonicalId);
      if (candidate.status === "ambiguous") {
        return `Ambiguous reference '${value}' at ${loc}: declared in ${candidate.handles.join(", ")}`;
      }
      return `Decision link '${value}' requires '${canonicalId}' at ${loc}`;
    }
  }

  return `Decision link '${value}' names an unknown decision or migration at ${loc}`;
}

/**
 * @typedef {object} IdSpaces what a schema line says about the space some nested ids are unique in
 * @property {boolean} attributesPerContext a concept attribute (`CAT`) is unique within its bounded
 *   context rather than across the model
 */

/** One space for every id: what a caller that passes no schema line gets. */
const MODEL_WIDE = Object.freeze({ attributesPerContext: false });

/** An unprefixed concept-attribute id. A prefixed one already names its space. */
const BARE_ATTRIBUTE_ID = /^CAT\d{3,}$/;

/**
 * The id spaces a schema line declares, read off the line itself.
 *
 * A line whose `attribute_ref` pattern admits no scope prefix cannot say which bounded context an
 * attribute belongs to, and its text says the attribute takes its context from its parent concept:
 * on that line an attribute id is unique within the context. A line whose pattern admits a prefix
 * resolves an attribute across the model, like any other typed id. A line without `attribute_ref`
 * declares no attribute ids, and the model-wide default holds.
 *
 * @param {Map<string, any>} registry schema documents keyed by path relative to the schema root
 * @returns {IdSpaces}
 */
export function deriveIdSpaces(registry) {
  for (const schema of registry.values()) {
    const pattern = schema?.$defs?.attribute_ref?.pattern;
    if (typeof pattern !== "string") continue;
    return { attributesPerContext: !new RegExp(pattern).test("context.CAT001") };
  }
  return MODEL_WIDE;
}

/** Separates an id from the space it was declared in. A NUL never appears in an id. */
const SPACE = "\u0000";

/** The two containers of activities: a process (2.8) and a story (2.1-2.7), each a root list. */
const ACTIVITY_PARENTS = new Set(["processes", "stories"]);
const INDEX = /^\[\d+\]$/;

/**
 * The space a declaration is unique in, as the key the duplicate pass indexes it by.
 *
 * - A process or story activity is unique within its parent. A reference to one written inside a
 *   process names an activity of the same parent, and every consumer resolves it there, so the same
 *   activity id under two parents names two activities. A reference written outside any process (an
 *   inquiry's `affects.process_activity_refs`) resolves by its exact string across the model, like
 *   any other reference, and names one activity only where one parent declares that id.
 * - A bare concept attribute is unique within its bounded context on a line that says so
 *   (`deriveIdSpaces`); the context is the declaring document's `scope:`, else its folder.
 * - Every other id is unique across the model, compared as declared, so a scope prefix partitions
 *   it and a bare id shares one space with every other bare id.
 *
 * The id itself leads the key, so the finding can name it.
 *
 * @param {IdSpaces} idSpaces
 * @param {string | null} context the declaring document's bounded context
 * @returns {(declared: string, pathStack: string[]) => string}
 */
function idSpaceOf(idSpaces, context) {
  return (declared, pathStack) => {
    const [, parentList, parentIndex, list, index] = pathStack;
    if (pathStack.length === 5 && ACTIVITY_PARENTS.has(parentList) && INDEX.test(parentIndex)
      && list === "activities" && INDEX.test(index)) {
      return `${declared}${SPACE}activity of ${pathStack.slice(0, 3).join(".")}`;
    }
    if (idSpaces.attributesPerContext && BARE_ATTRIBUTE_ID.test(declared)) {
      return `${declared}${SPACE}attribute in context ${context ?? ""}`;
    }
    return declared;
  };
}

/** `RT###` refs point to the resource-type CATALOG in the profiles, never into the model. */
export const CATALOG_REF_RE = /^([a-z][a-z0-9-]*\.)?RT\d{3,}$/;

/**
 * @typedef {object} ModelDocument
 * @property {string} relFile path relative to the model root, POSIX separators
 * @property {unknown} data the parsed YAML
 */

/**
 * @typedef {object} SourceLocator
 * @property {string} relFile path relative to the model root, POSIX separators
 * @property {Array<string | number>} path raw YAML mapping keys and numeric sequence indices,
 *   including the identity property for declarations; never split from a display location
 * @property {"value" | "key"} target selects the value, or the map entry's key at this path
 */

/**
 * @typedef {object} ReferenceFindings
 * @property {Array<{ value: string, loc: string, file: string, suggestions: string[], source: SourceLocator }>} missing
 *   `suggestions` are the declared ids that differ from `value` only by a prefix (the shared
 *   did-you-mean rule): a hint for the refusal, never a resolution
 * @property {Array<{ id: string, locations: string[], sources: SourceLocator[] }>} duplicates
 * @property {Array<{ file: string, message: string, source: SourceLocator }>} decisionRelatedErrors
 * @property {Array<{ file: string, message: string }>} visualComponentGraphErrors
 * @property {string[][]} parentCycles each ring in walk order, rotated to its lowest member
 * @property {Array<{ id: string, key: string, arm: string, loc: string, file: string }>} selfEdges
 * @property {Array<{ service: string, declared: string, envelope: string, loc: string, file: string }>} envelopeConflicts
 * @property {Array<{ id: string, band: import("./id-bands.mjs").RetiredBand, rebanded: string, loc: string, file: string }>} retiredBands
 */

/**
 * Resolve every reference the documents make against every id they declare.
 *
 * A reference resolves to the declaration whose id is the same string, across the whole model, by
 * the shared resolution function (`ref-resolve.mjs`, the one the model builder runs). A scope
 * prefix and its dot are part of the id: `CN001` and `orders.CN001` are two ids, so a bare
 * declaration is not also known by its document's scope, and a bare reference is not tried against
 * its own document's scope. A reference is MISSING exactly when the function answers `unresolved`;
 * a string declared more than once answers `ambiguous`, which the duplicate pass reports on its
 * own. The `scope:key` form is declared by the map entries of a scoped document, its scope being
 * the declared one or else the folder, and resolves by that composed string.
 *
 * A retired band is reported on the DECLARATION, once per id. A reference to a retired-band id
 * either resolves - to a declaration this pass already names, so repeating it per mention would
 * report one thing hundreds of times - or it does not, and is already a missing reference. The
 * declaration is therefore the complete set, and it is also the thing an author edits.
 *
 * @param {ModelDocument[]} documents every readable document, whether or not a schema knows it
 * @param {import("./reference-keys.mjs").ReferenceKeys} refKeys
 * @param {import("./id-bands.mjs").RetiredBandTable} [bandTable] what this schema line retires;
 *   omitted, nothing is retired, which is the right answer for a line that retires nothing
 * @param {Array<unknown>} [declaredBands] the bands the model itself declares
 * @param {IdSpaces} [idSpaces] the id spaces the schema line declares (`deriveIdSpaces`);
 *   omitted, every id outside an activity is unique across the model
 * @returns {ReferenceFindings}
 */
const DOMAIN_ID_RE = /^DMN\d{3,}$/;
const SUBDOMAIN_ID_RE = /^SDM\d{3,}$/;

/**
 * Every `domain_ref` a context declares, paired with the vocabulary the model declares for it.
 *
 * A `domain_ref` resolves three ways, and each has its own way of being wrong: a `DMN###` naming no
 * registry entry, an `SDM###` naming no nested subdomain, or a bare name outside the declared
 * vocabulary. All three are references that resolve to nothing, which is what cross-reference
 * validation means, so all three are errors here rather than advisories.
 *
 * The declared vocabulary is the `domains[]` registry when the model has one, and the model's own
 * source folders otherwise - the same two partitions the domain resolver reads, in the same order.
 *
 * @param {ModelDocument[]} documents
 * @returns {Array<{ context: string, ref: string, loc: string, file: string }>}
 */
function unresolvedDomainRefs(documents) {
  const domainIds = new Set();
  const subdomainIds = new Set();
  const names = new Set();
  const folders = new Set();

  for (const { relFile, data } of documents) {
    if (!data || typeof data !== "object") continue;
    if (relFile.includes("/")) folders.add(relFile.slice(0, relFile.indexOf("/")).toLowerCase());
    const registry = /** @type {Record<string, unknown>} */ (data).domains;
    if (!Array.isArray(registry)) continue;
    for (const domain of registry) {
      if (!domain || typeof domain !== "object") continue;
      const entry = /** @type {Record<string, unknown>} */ (domain);
      if (typeof entry.id === "string") domainIds.add(entry.id);
      if (typeof entry.name === "string") names.add(entry.name.toLowerCase());
      if (!Array.isArray(entry.subdomains)) continue;
      for (const subdomain of entry.subdomains) {
        if (subdomain && typeof subdomain === "object") {
          const nested = /** @type {Record<string, unknown>} */ (subdomain);
          if (typeof nested.id === "string") subdomainIds.add(nested.id);
        }
      }
    }
  }
  // A model with no registry falls back to its folders, which is the resolver's own second tier.
  const vocabulary = names.size > 0 ? names : folders;

  const findings = [];
  const visit = (node, path, relFile) => {
    if (Array.isArray(node)) {
      node.forEach((item, index) => visit(item, [...path, String(index)], relFile));
      return;
    }
    if (!node || typeof node !== "object") return;
    const record = /** @type {Record<string, unknown>} */ (node);
    const ref = record.domain_ref;
    if (typeof ref === "string" && ref) {
      const resolved = DOMAIN_ID_RE.test(ref)
        ? domainIds.has(ref)
        : SUBDOMAIN_ID_RE.test(ref)
          ? subdomainIds.has(ref)
          : vocabulary.has(ref.toLowerCase());
      if (!resolved) {
        const context = typeof record.name === "string" ? record.name : typeof record.id === "string" ? record.id : "(unnamed)";
        findings.push({ context, ref, loc: [relFile, ...path].join("."), file: relFile });
      }
    }
    for (const [key, value] of Object.entries(record)) visit(value, [...path, key], relFile);
  };
  for (const { relFile, data } of documents) visit(data, [], relFile);
  return findings;
}

function recoveryLimitWarnings(relFile, records, properties) {
  const findings = [];
  if (!Array.isArray(records)) return findings;
  for (const [index, record] of records.entries()) {
    for (const objective of ["rto", "rpo"]) {
      const limit = `${objective}_limit`;
      if (!properties?.[limit] || typeof record?.[objective] !== "string" ||
          !record[objective].trim() || Object.hasOwn(record, limit)) continue;
      const rule = "recovery-limit-unmeasurable";
      findings.push({
        file: relFile, rule,
        source: { relFile, path: ["resilience", index, objective], target: "value" },
        message: `[${rule}] ${relFile}.resilience.[${index}].${objective} has no numeric limit in '${limit}'`,
      });
    }
  }
  return findings;
}

export function resolveModelReferences(documents, refKeys, bandTable, declaredBands = [], idSpaces = MODEL_WIDE) {
  // Every declaration, as the shared resolution function indexes it: the id exactly as written and
  // the location it was declared at.
  const declarations = [];
  const keyedIndex = indexKeyedDeclarations(documents);
  const resolveCatalog = indexReferenceCatalogs(documents);
  const recoveryProperties = refKeys.schema
    ?.resolve("#/$defs/resilience_requirement", "design/quality.schema.yaml")?.schema?.properties;
  const optionIdPattern = refKeys.schema
    ?.resolve("#/$defs/decision_option_id", "governance/decisions.schema.yaml")?.schema?.pattern;
  const decisionOptionId = typeof optionIdPattern === "string" ? new RegExp(optionIdPattern) : null;
  const transitionOutcomes = refKeys.schema
    ?.resolve("#/$defs/expected_result", "governance/test-cases.schema.yaml")?.schema?.properties?.transition_outcomes;
  const declarationWarnings = [
    ...duplicateKeyedDeclarations(keyedIndex), ...multipleVisionWarnings(documents), ...conceptMappingWarnings(documents),
    ...needBindingWarnings(documents), ...operationSecurityWarnings(documents, keyedIndex),
  ];
  const relatedDeclarations = [];
  const relatedPatterns = decisionLinkPatterns(refKeys);
  const allDuplicates = new Map();
  /** @type {Map<string, SourceLocator[]>} exact properties, in the same order as duplicate locations */
  const declarationSources = new Map();
  // Duplicate detection runs over the whole model in one pass below, keyed by the space each id is
  // unique in; resolution needs only the id strings.
  const everything = new Map();
  const parentEdges = new Map();
  const selfEdges = [];
  const envelopeConflicts = [];
  const allRefs = [];
  const retiredBands = new Map();
  // Ownership, beside retirement: the same walk already knows each id and the folder it came from,
  // and the folder IS the slice a band is declared on. Collecting here rather than re-walking the
  // model keeps one traversal answering both id-band questions.
  const outOfBand = new Map();

  for (const { relFile, data } of documents) {
    if (!data || typeof data !== "object") continue;
    const record = /** @type {Record<string, unknown>} */ (data);
    const folderScope = folderScopeOf(relFile);

    const declaredHere = new Map();
    collectIds(data, declaredHere, new Map(), [relFile]);
    for (const [id, loc] of declaredHere) declarations.push({ id, handle: loc });
    for (const [id, loc] of declaredHere) {
      if (retiredBands.has(id)) continue;
      const band = retiredBandOf(id, bandTable);
      if (band) retiredBands.set(id, { id, band, rebanded: rebanded(id, band), loc, file: relFile });
    }
    if (declaredBands.length > 0 && folderScope) {
      for (const [id] of declaredHere) {
        // One finding per id, however many files declare it - the second declaration is a duplicate,
        // which is a different report with its own message.
        if (outOfBand.has(id)) continue;
        const finding = outOfBandFinding(id, folderScope, declaredBands);
        if (finding) outOfBand.set(id, { ...finding, file: relFile });
      }
    }
    collectParentEdges(data, parentEdges);
    collectSelfEdges(data, selfEdges, null, [relFile]);
    for (const conflict of collectEnvelopeConflicts(data, [], [relFile])) {
      envelopeConflicts.push({ ...conflict, file: relFile });
    }
    const schemaType = detectSchemaType(relFile);
    const schemaFile = schemaType ? (FILENAME_TO_SCHEMA[schemaType] ?? null) : null;
    if (schemaType === "blueprint") {
      declarationWarnings.push(...defaultTrackerWarnings(relFile, record.default_tracker, record.trackers));
      if (record.layout) {
        declarationWarnings.push(...reservedBandWarnings(relFile, record.layout, refKeys.declaredIdBands, bandTable));
      }
    }
    if (schemaType === "domain") {
      declarationWarnings.push(...operationIdKindWarnings(relFile, record.operations));
    }
    if (schemaType === "rules") {
      declarationWarnings.push(...ruleCategoryPrefixWarnings(relFile, record));
    }
    if (schemaType === "concepts") {
      declarationWarnings.push(...enumerationStateWarnings(relFile, record.enumerations));
    }
    if (schemaType === "story") {
      declarationWarnings.push(...useCaseBranchWarnings(relFile, record.use_cases));
    }
    if (schemaType === "quality" && recoveryProperties) {
      declarationWarnings.push(...recoveryLimitWarnings(relFile, record.resilience, recoveryProperties));
    }
    const decisions = schemaType === "decisions" && Array.isArray(record.decisions) ? record.decisions : [];
    if (decisionOptionId && schemaType === "decisions") {
      declarationWarnings.push(...decisionOptionWarnings(relFile, decisions, resolveCatalog.lookup, decisionOptionId));
    }
    if (transitionOutcomes && schemaType === "test-cases") {
      declarationWarnings.push(...transitionOutcomeWarnings(relFile, record, resolveCatalog.lookup));
    }
    const relatedRefs = relatedPatterns ? collectDecisionRelatedRefs(relFile, decisions, relatedPatterns.decision) : new Map();
    if (relatedPatterns && schemaType === "decisions") {
      for (const { id, location } of decisionDeclarations(record)) {
        relatedDeclarations.push({ id, handle: `${relFile}.${location}` });
      }
    }
    if (relatedPatterns && (schemaType === "migration" || schemaType === "migrations")) {
      for (const { id, location } of migrationDeclarations(record)) {
        relatedDeclarations.push({ id, handle: `${relFile}.${location}` });
      }
    }
    for (const ref of collectRefs(data, [], [relFile], refKeys, "", [], schemaFile)) {
      if (transitionOutcomes && schemaType === "test-cases" && isTransitionOutcomeReference(ref.source.path)) continue;
      if (relatedRefs.size > 0 && ref.source.target === "value" && relatedRefs.has(JSON.stringify(ref.source.path))) continue;
      allRefs.push({ ...ref, file: relFile, source: { relFile, ...ref.source } });
    }
    for (const ref of relatedRefs.values()) {
      allRefs.push({ ...ref, file: relFile, source: { relFile, ...ref.source } });
    }
  }
  // A migration's entity bodies and property values have the shape of the entity each change names,
  // so they are read by that kind's definition. A reference the walk above already holds is kept once.
  /** @type {Array<{ file: string, message: string }>} */
  let migrationKindConflicts = [];
  if (refKeys.schema) {
    const sourceKey = (ref) => `${ref.file}${SPACE}${JSON.stringify(ref.source.path)}${SPACE}${ref.source.target}`;
    const held = new Map(allRefs.map((ref, position) => [sourceKey(ref), position]));
    const bodies = readMigrationBodies(documents, refKeys.schema);
    migrationKindConflicts = bodies.kindConflicts;
    for (const { file, index, kind } of bodies.unknownPropertyKinds) {
      const rule = "migration-property-unknown-entity-type";
      declarationWarnings.push({
        file, rule, source: { relFile: file, path: ["changes", "properties", index, "entity_type"], target: "value" },
        message: `[${rule}] Unknown entity_type '${kind}' at ${file}.changes.properties[${index}].entity_type`,
      });
    }
    for (const { file, path, value, kind, conflicting } of bodies.changeTargets) {
      let status = conflicting ? "wrong-kind" : resolveCatalog.resolveKind(kind, value);
      if (!conflicting && (kind === "operation" || kind === "error") && value.includes(":")) {
        const collection = kind === "operation" ? "operations" : "errors";
        const candidates = keyedDeclarationsFor(keyedIndex, value, [collection]) ?? [];
        const matches = candidates.filter((candidate) => candidate.collection === collection);
        if (matches.length > 1) status = "ambiguous";
        else if (matches.length === 1) status = "resolved";
        else if (candidates.length > 0) status = "wrong-kind";
      }
      if (status === "resolved" || status === "unavailable") continue;
      const rule = `migration-change-target-${status}`;
      const location = path.map((part) => typeof part === "number" ? `[${part}]` : part).join(".");
      declarationWarnings.push({
        file, rule, source: { relFile: file, path, target: "value" },
        message: `[${rule}] '${value}' at ${file}.${location} needs one ${kind} declaration`,
      });
    }
    for (const ref of bodies.references) {
      const position = held.get(sourceKey(ref));
      if (position === undefined) {
        allRefs.push(ref);
      } else if (ref.keyedCollections || allRefs[position].advisory) {
        allRefs[position] = ref;
      }
    }
  }

  for (const { relFile, data } of documents) {
    if (!data || typeof data !== "object") continue;
    const declaredScope = /** @type {Record<string, unknown>} */ (data).scope;
    const context = typeof declaredScope === "string"
      ? declaredScope
      : folderScopeOf(relFile);
    collectIds(declarationsOf(relFile, data), everything, allDuplicates, [relFile], idSpaceOf(idSpaces, context), (space, path) => {
      const sources = declarationSources.get(space) ?? [];
      sources.push({ relFile, path, target: "value" });
      declarationSources.set(space, sources);
    });
  }

  const index = indexDeclarations(declarations);
  declarationWarnings.push(...contextDependencyFindings(documents, index));
  const relatedIndex = indexDeclarations(relatedDeclarations);
  // A migration's goal reference resolves to a Goal only, never to another declaration of its id.
  const goals = declaredGoals(documents);
  const occurrences = occurrenceConformance(documents);
  const missing = [];
  const decisionRelatedErrors = [];
  for (const ref of allRefs) {
    if (ref.recordIntent) {
      const { definition, label, rule, stereotype } = ref.recordIntent;
      const target = resolveCatalog.lookup([definition], ref.value);
      let problem;
      if (!ref.expectedDefinitions?.has(definition)) {
        problem = `must use ${label === "enumeration" ? "an" : "a"} ${label} ID`;
      } else if (target.status !== "resolved" || target.declarations.length !== 1) {
        problem = `must name one declared ${label}`;
      } else if (stereotype && target.declarations[0].entry.stereotype !== stereotype) {
        problem = `must have stereotype '${stereotype}'`;
      }
      if (problem) {
        declarationWarnings.push({
          file: ref.file, rule, source: ref.source,
          message: `[${rule}] '${ref.value}' at ${ref.loc} ${problem}`,
        });
      }
      continue;
    }
    if (ref.decisionRelated) {
      const message = decisionLinkError(relatedIndex, ref);
      if (message !== null) decisionRelatedErrors.push({ file: ref.file, message, source: ref.source });
      continue;
    }
    if (occurrences.ownsReference(ref.file, ref.source.path)) continue;
    if (CATALOG_REF_RE.test(ref.value)) continue;
    if (ref.advisory && isConceptPropertyMapReference(ref.file, ref.source.path)) continue;
    const keyedDeclarations = keyedDeclarationsFor(keyedIndex, ref.value, ref.keyedCollections);
    if (keyedDeclarations) {
      const warning = keyedReferenceWarning(keyedDeclarations, ref);
      if (warning) declarationWarnings.push(warning);
      continue;
    }
    const resolved = resolveReference(index, ref.value).status !== "unresolved";
    const catalog = ref.expectedDefinitions ? resolveCatalog(ref.expectedDefinitions, ref.value, ref.requireUniqueTarget) : null;
    if (catalog === "ambiguous") {
      const rule = "typed-reference-ambiguous";
      declarationWarnings.push({
        file: ref.file, rule, source: ref.source,
        message: `[${rule}] Several declarations match '${ref.value}' at ${ref.loc}`,
      });
      continue;
    }
    if (ref.releaseTarget) {
      const milestone = resolveCatalog(["milestone_ref"], ref.value);
      if (milestone === "resolved") continue;
      if (ref.advisory || resolved) {
        if (milestone === "unavailable") continue;
        const rule = "release-target-unknown-milestone";
        declarationWarnings.push({
          file: ref.file, rule, source: ref.source,
          message: `[${rule}] Release target '${ref.value}' at ${ref.loc} does not name a declared roadmap milestone`,
        });
        continue;
      }
    } else if (isMigrationGoalReference(ref.file, ref.source.path)) {
      if (goals.has(ref.value)) continue;
    } else if (ref.advisory || (resolved && catalog === "unresolved")) {
      if (catalog !== "unresolved") continue;
      const rule = "typed-reference-unresolved";
      declarationWarnings.push({
        file: ref.file, rule, source: ref.source,
        message: `[${rule}] Missing reference '${ref.value}' at ${ref.loc}`,
      });
      continue;
    } else if (resolved) {
      continue;
    }
    missing.push({ value: ref.value, loc: ref.loc, file: ref.file, suggestions: suggestDeclaredIds(index.byId.keys(), ref.value), source: ref.source });
  }

  const duplicates = [];
  for (const [space, locations] of allDuplicates.entries()) {
    if (isPartyRedeclaration(locations)) continue;
    duplicates.push({ id: space.split(SPACE)[0], locations, sources: declarationSources.get(space) ?? [] });
  }

  return {
    declarationWarnings,
    idSliceWarnings: idSliceWarnings(documents),
    migrationPlacement: migrationPlacementFindings(documents, (id) => resolveReference(index, id).status !== "unresolved"),
    migrationInquiries: migrationInquiryFindings(documents),
    migrationKindConflicts: { errors: migrationKindConflicts },
    goalRelations: goalRelationFindings(documents),
    decisionSupersession: decisionSupersessionFindings(documents),
    decisionRelatedErrors,
    serviceRunsIn: serviceRunsInFindings(documents),
    conceptCardinality: conceptCardinalityFindings(documents),
    missing,
    occurrenceErrors: occurrences.errors,
    duplicates,
    parentCycles: findParentCycles(parentEdges),
    visualComponentGraphErrors: refKeys.isReferenceAt?.(FILENAME_TO_SCHEMA.interactions, ["visual_components", 0], "contains", "visual_components")
      ? visualComponentGraphErrors(documents, (id) => resolveReference(index, id).status === "resolved")
      : [],
    selfEdges: selfEdges.map((edge) => ({ ...edge, file: edge.loc.split(".")[0] })),
    envelopeConflicts,
    retiredBands: [...retiredBands.values()],
    outOfBand: [...outOfBand.values()],
    unresolvedDomainRefs: unresolvedDomainRefs(documents),
  };
}
