// @ts-check
/**
 * Reference integrity over a blueprint model: what declares an id, what references one, and the
 * edge constructs that resolve while relating nothing.
 *
 * WHICH keys hold a reference is not decided here. The schema types every reference as a
 * metamodel `*_ref`, and `reference-keys.mjs` reads that off the schema tree once per run; the walk
 * below preserves the earlier parent/key checks and follows the exact schema path for other candidates.
 * A key the schema does not type is
 * still a reference when its value is a scope-qualified typed id, because nothing else is written
 * that way - so a free-form bag can carry a reference and it is still resolved.
 */

import { keyedCollections } from "./declaration-integrity.mjs";

export const ID_RE = /^([a-z][a-z0-9-]*\.)?[A-Z]{1,4}\d{3,}$/;

/** @param {import("./reference-keys.mjs").ReferenceKeys} refKeys */
export function decisionLinkPatterns(refKeys) {
  const metamodel = refKeys.schema?.resolve("metamodel.schema.yaml", "blueprint.schema.yaml")?.schema;
  const release = metamodel?.["x-gdsm"]?.schema_release;
  if (typeof release !== "string" || !release.startsWith("2.8.")) return null;
  const decision = metamodel.$defs?.decision_ref?.pattern;
  const migration = metamodel.$defs?.migration_ref?.pattern;
  if (typeof decision !== "string" || typeof migration !== "string") return null;
  return { decision: new RegExp(decision), migration: new RegExp(migration) };
}

/**
 * @param {string} file
 * @param {Array<{ id?: unknown, links?: { related?: unknown } }>} decisions
 * @param {RegExp} decisionPattern
 */
export function collectDecisionRelatedRefs(file, decisions, decisionPattern) {
  const refs = new Map();
  decisions.forEach((decision, decisionIndex) => {
    if (typeof decision?.id !== "string" || !decisionPattern.test(decision.id)) return;
    const related = decision.links?.related;
    if (!Array.isArray(related)) return;
    related.forEach((value, linkIndex) => {
      if (typeof value !== "string" || !ID_RE.test(value)) return;
      const loc = `${file}.decisions.[${decisionIndex}].links.related[${linkIndex}]`;
      const path = ["decisions", decisionIndex, "links", "related", linkIndex];
      refs.set(JSON.stringify(path), { key: "related", value, loc, source: { path, target: "value" }, decisionRelated: true });
    });
  });
  return refs;
}

/** The scope-qualified form alone - the one shape that is a reference wherever it appears. */
const SCOPED_ID_RE = /^[a-z][a-z0-9-]*\.[A-Z]{1,4}\d{3,}$/;

/**
 * Format 2 of `operation_ref` and `error_ref`: the declaring document's scope and the entry's key
 * in the `operations` / `errors` map, `orders:placeOrder`. Anchored so a stray colon cannot match.
 */
export const KEYED_REF_RE = /^[a-z][a-z0-9-]*:[a-z][a-zA-Z0-9]*$/;

/** Keys that DECLARE an id. `x-model-id` is the models layer's, where `id` means something else. */
const DECLARATION_KEYS = new Set(["id", "x-model-id"]);

/** A scoped id under one of these illustrates a shape; it references nothing. */
const EXAMPLE_KEYS = new Set(["example", "examples"]);

/**
 * Does this schema error concern an entity's IDENTITY or a typed REFERENCE?
 *
 * `--compat` exists so a model authored against an older minor can still be worked with while it is
 * migrated: a deprecated field or an unknown optional property should not stop the tooling. It was
 * implemented as a single global demotion of *every* schema failure, which also swallowed the two
 * classes that leave a model structurally unusable downstream:
 *
 *   - **identity** - a missing, malformed or non-string `id`. Every entity in the graph is keyed by
 *     it; without one the builder cannot address the entity at all.
 *   - **references** - a `*_ref` / `*_refs[]` that is absent or the wrong shape. Relations are built
 *     from these, so a demoted reference error becomes a silently missing edge rather than a warning.
 *
 * Everything else stays demotable. "What counts as a reference" is the derived key set the caller
 * passes, so this and the reference walk read one definition. Key-only rather than parent-qualified
 * here, deliberately: this decides what `--compat` may RELAX, and over-including keeps an error
 * fatal, which is the safe direction.
 *
 * @returns true when the error must stay fatal even under --compat.
 */
export function isIdentityOrReferenceViolation(instancePath, message, refKeys) {
  // A `required` failure is the one case the instancePath cannot classify: Ajv points it at the
  // PARENT object ("/concepts/0"), never at the missing key, so the key has to come from the text.
  //
  // Measured against the pinned Ajv 8.20: the message is `must have required property 'id'` -
  // single quotes, deterministically, including when the property name itself contains a quote.
  // (Ajv has no locale mechanism here; ajv-i18n is a separate opt-in package this stack does not use.)
  //
  // The parse is therefore correct today, and the guard below is for the day it is not: if a message
  // announces a missing required property but the key cannot be read out of it, FAIL SAFE and keep
  // the error fatal. Getting this wrong in the other direction is silent - a missing `id` would be
  // quietly demoted to a warning under --compat and the model would build with an unaddressable entity.
  //
  // The guard covers a change in Ajv's ENGLISH message format (quoting, wording). It cannot cover
  // localization: a translated message matches nothing here and every required-error would become
  // demotable. So installing `ajv-i18n` in either validator stack is a decision that has to come
  // back to this function - it is not a drop-in.
  const text = String(message ?? "");
  const required = /must have required property '([^']+)'/.exec(text);
  if (required) {
    const key = required[1];
    if (key === "id" || refKeys.keys.has(key)) return true;
  } else if (/required property/i.test(text)) {
    return true;
  }

  // Reduce the Ajv instancePath to its last named segment: "/concepts/0/id" → "id".
  const segments = String(instancePath ?? "")
    .split("/")
    .filter((segment) => segment !== "" && !/^\d+$/.test(segment));
  const leaf = segments[segments.length - 1];
  if (!leaf) return false;
  return leaf === "id" || refKeys.keys.has(leaf);
}

/**
 * Every id a node declares, with where it was declared, and every id declared more than once.
 *
 * `spaceOf` names the space a declaration is unique in, as the key both maps are indexed by. It
 * defaults to the declared string itself, one space for the whole model, which is what reference
 * resolution needs. The duplicate check passes a narrower space for the kinds whose identity is
 * scoped to a parent or a bounded context; see `cross-references.mjs`.
 *
 * @param {(declared: string, pathStack: string[]) => string} [spaceOf]
 * @param {(space: string, path: Array<string | number>) => void} [onDeclaration]
 *   Receives every exact identity property, including the first occurrence in a duplicate group.
 * @param {Array<string | number>} [sourcePath] raw YAML keys and numeric sequence indices;
 *   independent of the legacy display path, which is never parsed to recover source locations
 */
export function collectIds(node, ids = new Map(), duplicates = new Map(), pathStack = [], spaceOf = (declared) => declared, onDeclaration, sourcePath = []) {
  if (Array.isArray(node)) {
    node.forEach((item, idx) => collectIds(item, ids, duplicates, [...pathStack, `[${idx}]`], spaceOf, onDeclaration, [...sourcePath, idx]));
    return { ids, duplicates };
  }
  if (!node || typeof node !== "object") return { ids, duplicates };

  for (const key of DECLARATION_KEYS) {
    // Scenario and activity-step identities belong to their containers.
    // The scenario order and occurrence checks each enforce their own local uniqueness.
    if (key === "id") {
      const activityStep = /^PAS\d{3,}$/.test(node.id) && pathStack.at(-2) === "steps" && pathStack.at(-4) === "activities"
        && ["processes", "stories"].includes(pathStack.at(-6));
      if (pathStack.at(-2) === "main_scenario" || activityStep) {
        continue;
      }
    }
    const declared = node[key];
    if (typeof declared !== "string" || !ID_RE.test(declared)) continue;
    const loc = pathStack.join(".") || "root";
    const space = spaceOf(declared, pathStack);
    onDeclaration?.(space, [...sourcePath, key]);
    if (ids.has(space)) {
      const current = duplicates.get(space) ?? [ids.get(space)];
      current.push(loc);
      duplicates.set(space, current);
    } else {
      ids.set(space, loc);
    }
  }

  for (const [k, v] of Object.entries(node)) {
    collectIds(v, ids, duplicates, [...pathStack, k], spaceOf, onDeclaration, [...sourcePath, k]);
  }
  return { ids, duplicates };
}

/**
 * A location that declares a party - `…parties.[3]`, at any depth.
 *
 * Also matches the `parties[3]` spelling, so a caller that joins its path stack without a separator
 * before the index is covered too.
 */
const PARTY_DECLARATION = /(?:^|\.)parties\.?\[\d+\]$/;

/**
 * Is this repeated id a party declared in several files rather than a genuine duplicate?
 *
 * A party is dual-sourced and re-declared by design: an arch document requires `parties` at its
 * root, so a context map split across slice folders re-states the party in every slice, and the
 * org layer states it again. The shared `PRT###` is what makes those declarations ONE party - so
 * repeating it is the correct, intended state, not a collision.
 *
 * The exemption is deliberately narrow: EVERY location must be a party declaration. An id used once
 * as a party and once as anything else is still a duplicate, and still reported.
 */
export function isPartyRedeclaration(locations) {
  return locations.length > 1 && locations.every((loc) => PARTY_DECLARATION.test(loc));
}

function requiresUniqueTarget(schemaFile, sourcePath, key) {
  const [collection, , section, subsection] = sourcePath;
  switch (schemaFile) {
    case "governance/test-cases.schema.yaml":
      return section === "validates" && (sourcePath.length === 3 || sourcePath.length === 4 && subsection === "ui");
    case "migration.schema.yaml":
    case "migrations.schema.yaml": {
      const migrationRecord = schemaFile === "migration.schema.yaml"
        ? collection === "migration" && sourcePath.length === 1
        : collection === "migrations" && sourcePath.length === 2;
      return migrationRecord && (key === "related_decisions" || key === "leverage_refs");
    }
    case "governance/leverage.schema.yaml":
      return collection === "leverage_points" && sourcePath.length === 2
        && (key === "decision_refs" || key === "finding_refs" || key === "migration_refs");
    case "design/quality.schema.yaml":
      return collection === "findings" && sourcePath.length === 2 && (key === "decision_refs" || key === "migration_ref");
    default:
      return false;
  }
}

const RECORD_INTENTS = new Map([
  ["lifecycle_enumeration_ref", {
    schemaFile: "design/concepts.schema.yaml", collection: "concepts",
    definition: "enumeration_ref", label: "enumeration", rule: "lifecycle-enumeration-reference",
  }],
  ["constrained_root_ref", {
    schemaFile: "design/rules.schema.yaml", collection: "structural",
    definition: "concept_ref", label: "concept", rule: "constrained-root-reference", stereotype: "aggregate-root",
  }],
  ["rto_metric_ref", {
    schemaFile: "design/quality.schema.yaml", collection: "resilience",
    definition: "metric_ref", label: "metric", rule: "recovery-metric-reference",
  }],
  ["rpo_metric_ref", {
    schemaFile: "design/quality.schema.yaml", collection: "resilience",
    definition: "metric_ref", label: "metric", rule: "recovery-metric-reference",
  }],
  ["risk_ref", {
    schemaFile: "governance/motivation.schema.yaml", collection: "trade_offs",
    definition: "risk_ref", label: "risk", rule: "trade-off-risk-reference",
  }],
]);

/**
 * Every reference a document makes, with where it was written.
 *
 * Two ways in. A key the schema types as a reference (`refKeys`, parent-qualified) yields its
 * string value, or each string of its array, when the value is a typed id - or the `scope:key`
 * form, where the definition allows it. A key the schema does NOT type still yields a value that
 * is a scope-qualified typed id, except in declaration keys, examples and the executable
 * migration title. A bare `TM001` under an untyped key could be a name. Arrays are
 * transparent: an item is walked with the key that held the array as its parent.
 * `source.path` keeps raw keys and numeric indices beside the legacy `loc` display string;
 * `source.target` distinguishes a reference map key from the value at that path.
 */
export function collectRefs(node, refs = [], pathStack = [], refKeys, parent = "", sourcePath = [], schemaFile = null, document = node) {
  if (!refKeys) {
    throw new Error("collectRefs needs the derived reference keys; see reference-keys.mjs");
  }
  if (Array.isArray(node)) {
    node.forEach((item, index) => {
      collectRefs(item, refs, [...pathStack, `[${index}]`], refKeys, parent, [...sourcePath, index], schemaFile, document);
    });
    return refs;
  }
  if (!node || typeof node !== "object") {
    return refs;
  }

  for (const [key, value] of Object.entries(node)) {
    // A map whose KEYS the schema types as references - per-environment configuration is the one
    // shape that has them. Same admission rule as a value: id-shaped is a reference, anything else
    // is a name, and a name is checked by nothing here.
    if (refKeys.isKeyReference?.(parent, key) && value && typeof value === "object" && !Array.isArray(value)) {
      for (const entryKey of Object.keys(value)) {
        if (ID_RE.test(entryKey)) {
          refs.push({
            key,
            value: entryKey,
            loc: [...pathStack, key, entryKey].join("."),
            source: { path: [...sourcePath, key, entryKey], target: "key" },
          });
        }
      }
    }
    const isTypedReference = typeof refKeys.isReferenceAt === "function"
      ? refKeys.isReferenceAt(schemaFile, sourcePath, key, parent)
      : refKeys.isReference(parent, key);
    const intent = RECORD_INTENTS.get(key);
    const recordIntent = isTypedReference && intent?.schemaFile === schemaFile && intent.collection === sourcePath[0]
      && sourcePath.length === 2 && typeof sourcePath[1] === "number" ? intent : undefined;
    const isMigrationTitle = schemaFile === "migration.schema.yaml"
      && sourcePath.length === 1 && sourcePath[0] === "migration" && key === "title";
    const legacyKeyed = isTypedReference && (typeof refKeys.acceptsKeyedFormAt === "function"
      ? refKeys.acceptsKeyedFormAt(schemaFile, sourcePath, key, parent)
      : refKeys.acceptsKeyedForm(parent, key));
    const untypedAllowed = !isMigrationTitle && !DECLARATION_KEYS.has(key) && !EXAMPLE_KEYS.has(key);

    const visitValue = (candidate, indices) => {
      if (Array.isArray(candidate)) {
        candidate.forEach((item, index) => visitValue(item, [...indices, index]));
        return;
      }
      if (typeof candidate !== "string") return;
      const isId = ID_RE.test(candidate);
      const isKeyed = KEYED_REF_RE.test(candidate);
      const previouslyRequired = indices.length <= 1 && (isTypedReference
        ? isId || (legacyKeyed && isKeyed)
        : untypedAllowed && SCOPED_ID_RE.test(candidate));
      if (!previouslyRequired && (!untypedAllowed || (!isId && !isKeyed))) return;

      const path = [...sourcePath, key, ...indices];
      const leverageMembership = schemaFile === "governance/leverage.schema.yaml" &&
        (key === "pareto_core" || key === "depends_on" || key === "realized_by");
      const requireUniqueTarget = requiresUniqueTarget(schemaFile, sourcePath, key);
      const definitions = schemaFile &&
        (recordIntent || key === "release_target" || leverageMembership || requireUniqueTarget || !isTypedReference || !previouslyRequired)
        ? refKeys.schema?.definitionsAt(schemaFile, path, candidate, document)
        : undefined;
      const releaseTarget = definitions?.has("release_target") ?? false;
      if (releaseTarget && !definitions?.has("milestone_ref")) return;
      if (!previouslyRequired && !definitions?.size) return;

      const collections = isKeyed
        ? keyedCollections(definitions ?? refKeys.defsOfAt?.(schemaFile, sourcePath, key, parent) ?? refKeys.defsOf?.(parent, key) ?? [])
        : [];
      if (isKeyed && !legacyKeyed && !collections.length) return;
      const displayKey = key + indices.map((index) => `[${index}]`).join("");
      refs.push({
        key,
        value: candidate,
        ...(isKeyed ? { keyedCollections: collections } : {}),
        ...(releaseTarget ? { releaseTarget } : {}),
        ...(definitions?.size ? { expectedDefinitions: definitions } : {}),
        ...(recordIntent && indices.length === 0 ? { recordIntent } : {}),
        ...(requireUniqueTarget ? { requireUniqueTarget } : {}),
        ...(!previouslyRequired ? { advisory: true } : {}),
        loc: [...pathStack, displayKey].join("."),
        source: { path, target: "value" },
      });
    };
    visitValue(value, []);
    // At this routed dictionary position the key is an author-chosen handle.
    const isDomainEntry = schemaFile === "design/domain.schema.yaml" && sourcePath.length === 1
      && (parent === "operations" || parent === "errors");
    if (value && typeof value === "object" && (isDomainEntry || !EXAMPLE_KEYS.has(key))) {
      collectRefs(value, refs, [...pathStack, key], refKeys, key, [...sourcePath, key], schemaFile, document);
    }
  }
  return refs;
}

/**
 * Every nested service whose `system_ref` names a party other than the one it is declared under.
 *
 * A service nested under a party is a component of that party by position; `system_ref` states the
 * same fact by reference. Two statements of one fact that disagree is a contradiction, so it is an
 * error rather than a preference for either. A service whose `system_ref` names its own envelope
 * is redundancy, not contradiction, and is left alone; a service under a root-declared context has
 * no envelope and cannot conflict here. Ids compare as whole strings, prefix included, so
 * `billing.PRT001` and `PRT001` are two parties.
 *
 * A party declared without an id gives the comparison no basis and is skipped; the schema requires
 * the id from v2.8, so that state is reported already.
 */
export function collectEnvelopeConflicts(node, hits = [], pathStack = []) {
  const parties = node && typeof node === "object" ? node.parties : undefined;
  if (!Array.isArray(parties)) return hits;
  parties.forEach((party, partyIndex) => {
    if (!party || typeof party !== "object" || typeof party.id !== "string") return;
    const envelope = party.id;
    (Array.isArray(party.contexts) ? party.contexts : []).forEach((context, contextIndex) => {
      if (!context || typeof context !== "object") return;
      (Array.isArray(context.services) ? context.services : []).forEach((service, serviceIndex) => {
        if (!service || typeof service !== "object" || typeof service.system_ref !== "string") return;
        if (service.system_ref === envelope) return;
        hits.push({
          service: typeof service.id === "string" ? service.id : String(service.name ?? "?"),
          declared: service.system_ref,
          envelope,
          loc: [...pathStack, "parties", `[${partyIndex}]`, "contexts", `[${contextIndex}]`, "services", `[${serviceIndex}]`, "system_ref"].join("."),
        });
      });
    });
  });
  return hits;
}

/**
 * Edge constructs: a container key, and the arms inside each item that name the edge's TARGET.
 *
 * These are directed edges nested on their source, so an entry naming the declaring entity's own id
 * is an edge from a thing to itself. It relates nothing, no consumer can walk it, and every id in it
 * resolves - so the reference walk above sees a model in perfect order.
 *
 * A table rather than a rule over every reference, because naming your own id is not wrong
 * everywhere. A block carrying a back-pointer to the record it belongs to states its own provenance
 * and is correct read on its own. What separates these is that the object IS an edge: it exists only
 * to relate two units, so the two ends being equal empties it.
 *
 * Matching is on the literal id, the same comparison the reference walk makes. A scope prefix is
 * part of an id here, so `billing.TM001` and `TM001` are two ids - and a reference to one from a
 * file declaring the other is already reported as dangling.
 */
const EDGE_TARGET_ARMS = new Map([
  ["interacts_with", ["team_ref", "department_ref", "party_ref"]],
  ["relations", ["party_ref", "target"]],
]);

/**
 * Every edge that names its own declarer, with the id, the construct and where it was written.
 *
 * The declarer is the NEAREST enclosing object carrying a typed id, so a team nested inside a party
 * is judged against its own id rather than the party's.
 */
export function collectSelfEdges(node, hits = [], declarer = null, pathStack = []) {
  if (Array.isArray(node)) {
    node.forEach((item, idx) => collectSelfEdges(item, hits, declarer, [...pathStack, `[${idx}]`]));
    return hits;
  }
  if (!node || typeof node !== "object") return hits;

  const own =
    typeof node.id === "string" && ID_RE.test(node.id) ? node.id : declarer;

  for (const [key, value] of Object.entries(node)) {
    const arms = EDGE_TARGET_ARMS.get(key);
    if (arms && own && Array.isArray(value)) {
      value.forEach((edge, idx) => {
        if (!edge || typeof edge !== "object" || Array.isArray(edge)) return;
        for (const arm of arms) {
          if (edge[arm] === own) {
            hits.push({ id: own, key, arm, loc: [...pathStack, `${key}[${idx}]`, arm].join(".") });
          }
        }
      });
    }
    collectSelfEdges(value, hits, own, [...pathStack, key]);
  }
  return hits;
}

/**
 * Every `{ id, parent }` pair in the model, wherever it appears.
 *
 * `parent` names a container of the same type as its declarer, which makes it a hierarchy, and a
 * hierarchy can be written as a ring. **A ring is invisible to reference checking**: every id
 * resolves, so `collectRefs` reports nothing, and a consumer walking upward from any member never
 * terminates. The two constructs that use it - a department's parent department and a deployment
 * scope's parent scope - are equally capable of it, so this collects both rather than one.
 *
 * Keyed on the declaring object's own id, so the result is the edge set a walk would follow.
 */
export function collectParentEdges(node, edges = new Map()) {
  if (Array.isArray(node)) {
    node.forEach((item) => collectParentEdges(item, edges));
    return edges;
  }
  if (!node || typeof node !== "object") return edges;

  if (
    typeof node.id === "string" &&
    ID_RE.test(node.id) &&
    typeof node.parent === "string" &&
    ID_RE.test(node.parent)
  ) {
    edges.set(node.id, node.parent);
  }

  for (const value of Object.values(node)) collectParentEdges(value, edges);
  return edges;
}

/**
 * The `parent` chains that close on themselves, each reported once.
 *
 * A self-reference (`A -> A`) is the one-element case and is returned like any other, because it is
 * the same defect: a walk that cannot terminate. Each cycle is rendered starting from its
 * alphabetically lowest member so the same ring reads identically however it was reached, and so two
 * runs over one model produce the same text.
 */
export function findParentCycles(edges) {
  const cycles = [];
  const seen = new Set();

  for (const start of edges.keys()) {
    if (seen.has(start)) continue;

    const path = [];
    const onPath = new Map();
    let current = start;

    while (current !== undefined && !seen.has(current)) {
      if (onPath.has(current)) {
        const ring = path.slice(onPath.get(current));
        // Rotate to the lowest member: one ring, one rendering, whichever node was entered first.
        const lowest = ring.indexOf([...ring].sort()[0]);
        cycles.push([...ring.slice(lowest), ...ring.slice(0, lowest)]);
        break;
      }
      onPath.set(current, path.length);
      path.push(current);
      current = edges.get(current);
    }

    for (const id of path) seen.add(id);
  }

  return cycles;
}
