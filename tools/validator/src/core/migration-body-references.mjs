// @ts-check
/**
 * The typed references a migration writes inside its entity bodies and property values.
 *
 * A migration document's schema leaves `before`, `after` and a property change's `value` open: their
 * shape is the shape of the entity the change names. A reference written there is therefore read by
 * the definition of that entity's kind (`kindDefinition`), walked beside the body, field by field:
 * `scope_ref` in an added resource is a deployment-scope reference because the resource definition
 * types it so, and the same id-shaped string under a field the definition leaves untyped is text.
 *
 * - An entity change: every body in `before` and `after`, each part of a split included, read by the
 *   definition of its `entity_type`. The body's own `id` declares and is not read.
 * - A property change of kind `set` or `append`: `value`, read by the type of `property` (a dot path)
 *   on the target's definition; for `append`, by the type of one item of that list. The target's kind
 *   is the kind whose id form the target matches, when exactly one definition answers; the replay
 *   writes to that entity whatever the change says. A change whose `entity_type` names a kind of
 *   another definition contradicts its target and is reported. A target no id form settles is read by
 *   the change's `entity_type`, and one that names none is not read.
 *
 * Each reference comes back in the shape the reference walk gives (`references.mjs`), so it resolves
 * against the same declaration index and is reported the same way.
 */

import { kindDefinition } from "./migration-entity-bodies.mjs";
import { MIGRATION_KINDS, migrationKindOf } from "./migration-kinds.mjs";
import { ID_RE, KEYED_REF_RE } from "./references.mjs";
import { detectSchemaType } from "./schema-types.mjs";
import { isRecord } from "./record.mjs";
import { isDomainKeyRef } from "./operation-keys.mjs";
import { keyedCollections } from "./declaration-integrity.mjs";

/** Keys that declare an id rather than reference one. */
const DECLARATION_KEYS = new Set(["id", "x-model-id"]);

/** Keys whose values illustrate a shape. */
const EXAMPLE_KEYS = new Set(["example", "examples"]);

/** The property-change kinds that write a value. */
const VALUE_KINDS = new Set(["set", "append"]);

// Restrict the predicates whose endpoint families are fixed. Generic relationship predicates
// keep the endpoint's inferred type, as do the unrestricted sides of specific predicates.
/** @type {Record<string, { subject?: readonly string[], object?: readonly string[] }>} */
const RELATIONSHIP_KINDS = {
  produces: { subject: ["operation"], object: ["operation"] },
  reacts_to: { subject: ["operation"], object: ["operation"] },
  translates: { subject: ["operation"], object: ["operation"] },
  requires: { subject: ["operation"], object: ["operation"] },
  initiated_by: { subject: ["operation"], object: ["actor"] },
  governed_by: { subject: ["operation"], object: ["rule", "transition"] },
  precondition: { subject: ["operation"], object: ["rule", "transition"] },
  preconditions: { subject: ["operation"], object: ["rule", "transition"] },
  postcondition: { subject: ["operation"], object: ["rule", "transition"] },
  postconditions: { subject: ["operation"], object: ["rule", "transition"] },
  context_depends_on: { subject: ["context"], object: ["context"] },
  "goal.kpi": { subject: ["goal"], object: ["kpi"] },
  has_error: { subject: ["operation"], object: ["error"] },
  action_on_screen: { subject: ["ui-action"], object: ["screen"] },
  action_triggers_operation: { subject: ["ui-action"], object: ["operation"] },
  nav_from: { subject: ["ui-navigation"], object: ["screen"] },
  nav_to: { subject: ["ui-navigation"], object: ["screen"] },
  transition_rules: { subject: ["concept"], object: ["transition"] },
  association: { subject: ["concept"], object: ["concept"] },
  interaction: { subject: ["actor"], object: ["concept", "operation"] },
  concepts: { subject: ["rule"], object: ["concept"] },
  concept: { subject: ["transition"], object: ["concept"] },
  screen_uses_model: { subject: ["screen"], object: ["model"] },
  screen_motivated_by: { subject: ["screen"], object: ["goal"] },
  screen_decision: { subject: ["screen"], object: ["decision"] },
  screen_validated_by: { subject: ["screen"], object: ["test-case"] },
  screen_story: { subject: ["screen"], object: ["process"] },
  question_answered_by: { subject: ["question"], object: ["operation"] },
  question_about: { subject: ["question"], object: ["concept"] },
  question_motivated_by: { subject: ["question"], object: ["goal"] },
  question_stakeholder: { subject: ["question"], object: ["actor"] },
  test_validates_question: { subject: ["test-case"], object: ["question"] },
  decision_motivated_by_question: { subject: ["decision"], object: ["question"] },
  example_validates: { subject: ["operation"], object: ["test-case"] },
  user_story_actor: { subject: ["user-story"], object: ["actor"] },
  user_story_operation: { subject: ["user-story"], object: ["operation"] },
  user_story_test_case: { subject: ["user-story"], object: ["test-case"] },
  user_story_use_case: { subject: ["user-story"], object: ["use-case"] },
  use_case_actor: { subject: ["use-case"], object: ["actor"] },
  use_case_user_story: { subject: ["use-case"], object: ["user-story"] },
  use_case_story: { subject: ["use-case"], object: ["process"] },
  use_case_screen: { subject: ["use-case"], object: ["screen"] },
  use_case_operation: { subject: ["use-case"], object: ["operation"] },
  milestone_dependency: { subject: ["milestone"], object: ["milestone"] },
  milestone_deliverable: { subject: ["milestone"] },
  risk_goal: { subject: ["risk"], object: ["goal"] },
  capability_goal: { subject: ["capability"], object: ["goal"] },
  assumption_risk: { subject: ["assumption"], object: ["risk"] },
  goal_assumption: { subject: ["goal"], object: ["assumption"] },
  value_stream_capability: { subject: ["value-stream"], object: ["capability"] },
  value_stream_goal: { subject: ["value-stream"], object: ["goal"] },
  value_stream_kpi: { subject: ["value-stream"], object: ["kpi"] },
  value_stream_actor: { subject: ["value-stream"], object: ["actor"] },
  org_contains_dept: { subject: ["party"], object: ["department"] },
  org_contains_team: { subject: ["party"], object: ["team"] },
  dept_has_team: { subject: ["department"], object: ["team"] },
};

/**
 * @typedef {import("./reference-keys.mjs").SchemaReferenceReader} SchemaReferenceReader
 * @typedef {{ value: string, path: Array<string | number>, target: "value" | "key", keyedCollections?: string[] }} BodyReferencePath
 * @typedef {{ key: string, value: string, loc: string, file: string, source: { relFile: string, path: Array<string | number>, target: "value" | "key" }, keyedCollections?: string[] }} BodyReference
 */

/** @param {Array<string | number>} path */
const displayPath = (path) => path.map((segment) => (typeof segment === "number" ? `[${segment}]` : segment));

/**
 * The schema a kind's bodies are read by, with the document it sits in, or null.
 *
 * @param {SchemaReferenceReader} reader
 * @param {unknown} entityType
 */
function bodySchemaOf(reader, entityType) {
  const route = kindDefinition(entityType, (file) => reader.hasFile(file));
  if (!route) return null;
  const target = reader.resolve(`${route.file}#/$defs/${route.definition}`, "");
  if (!target) return null;
  if (entityType !== "contract") return { schema: target.schema, file: target.file };
  // A contract body is one contract of any kind the contracts map holds.
  const variants = Object.entries(target.schema?.properties ?? {})
    .filter(([name]) => name !== "security_schemes")
    .map(([, variant]) => variant);
  return { schema: { anyOf: variants }, file: target.file };
}

/**
 * The kind whose id form a target matches, when exactly one definition answers.
 *
 * @param {SchemaReferenceReader} reader
 * @param {boolean} [includeAlternatives]
 * @returns {(target: string) => string | null}
 */
function kindOfTarget(reader, includeAlternatives = false) {
  /** @type {Array<{ kind: string, pattern: RegExp, definition: string }>} */
  const forms = [];
  for (const kind of Object.keys(MIGRATION_KINDS)) {
    const body = bodySchemaOf(reader, kind);
    const id = body?.schema?.properties?.id ?? (includeAlternatives ? body?.schema?.properties?.["x-model-id"] : undefined);
    if (!id || typeof id !== "object") continue;
    const shape = typeof id.$ref === "string" ? reader.resolve(id.$ref, body.file)?.schema : id;
    const patterns = includeAlternatives ? [shape, ...(shape?.anyOf ?? []), ...(shape?.oneOf ?? [])] : [shape];
    for (const candidate of patterns) {
      if (typeof candidate?.pattern !== "string") continue;
      forms.push({ kind, pattern: new RegExp(candidate.pattern, "u"), definition: MIGRATION_KINDS[kind].definition.join("#") });
    }
  }
  return (target) => {
    if (includeAlternatives && !ID_RE.test(target)) return null;
    const matches = forms.filter((form) => form.pattern.test(target));
    const definitions = new Set(matches.map((form) => form.definition));
    return definitions.size === 1 ? matches[0].kind : null;
  };
}

/**
 * The schemas `segments` reaches from `schema`, through references, alternatives, lists and maps.
 *
 * @param {SchemaReferenceReader} reader
 * @param {any} schema
 * @param {string} file
 * @param {string[]} segments
 * @param {number} [depth]
 * @returns {Array<{ schema: any, file: string }>}
 */
function schemasAt(reader, schema, file, segments, depth = 0) {
  if (!schema || typeof schema !== "object" || depth > 32) return [];
  /** @type {Array<{ schema: any, file: string }>} */
  const reached = [];
  if (typeof schema.$ref === "string") {
    const target = reader.resolve(schema.$ref, file);
    if (target) reached.push(...schemasAt(reader, target.schema, target.file, segments, depth + 1));
  }
  for (const alternative of [...(schema.anyOf ?? []), ...(schema.oneOf ?? []), ...(schema.allOf ?? [])]) {
    reached.push(...schemasAt(reader, alternative, file, segments, depth + 1));
  }
  if (segments.length === 0) {
    reached.push({ schema, file });
    return reached;
  }
  const [segment, ...rest] = segments;
  if (/^\d+$/.test(segment) && schema.items && typeof schema.items === "object") {
    reached.push(...schemasAt(reader, schema.items, file, rest, depth + 1));
  }
  if (schema.properties && Object.hasOwn(schema.properties, segment)) {
    reached.push(...schemasAt(reader, schema.properties[segment], file, rest, depth + 1));
  } else {
    let matched = false;
    for (const [pattern, child] of Object.entries(schema.patternProperties ?? {})) {
      if (!new RegExp(pattern, "u").test(segment)) continue;
      matched = true;
      reached.push(...schemasAt(reader, child, file, rest, depth + 1));
    }
    if (!matched && schema.additionalProperties && typeof schema.additionalProperties === "object") {
      reached.push(...schemasAt(reader, schema.additionalProperties, file, rest, depth + 1));
    }
  }
  return reached;
}

/**
 * Walk `value` beside `schema`, recording each string the schema types as a reference.
 *
 * @param {SchemaReferenceReader} reader
 * @param {any} schema
 * @param {string} file
 * @param {unknown} value
 * @param {Array<string | number>} path
 * @param {Map<string, BodyReferencePath>} found
 * @param {Set<string>} seen
 */
function walk(reader, schema, file, value, path, found, seen) {
  if (!schema || typeof schema !== "object" || value === null || value === undefined) return;
  const where = JSON.stringify(path);
  const definitions = reader.refDefsOf(schema, file);
  if (definitions.length > 0) {
    const collections = keyedCollections(definitions);
    const accept = (/** @type {unknown} */ candidate) =>
      typeof candidate === "string" && (ID_RE.test(candidate) || (collections.length > 0 && KEYED_REF_RE.test(candidate)));
    const remember = (/** @type {string} */ candidate, /** @type {Array<string | number>} */ sourcePath) => {
      const location = `${JSON.stringify(sourcePath)}value`;
      const existing = found.get(location);
      const acceptedCollections = KEYED_REF_RE.test(candidate)
        ? [...new Set([...(existing?.keyedCollections ?? []), ...collections])]
        : undefined;
      found.set(location, {
        value: candidate, path: sourcePath, target: "value",
        ...(acceptedCollections ? { keyedCollections: acceptedCollections } : {}),
      });
    };
    if (accept(value)) {
      remember(/** @type {string} */ (value), path);
    } else if (Array.isArray(value)) {
      value.forEach((item, index) => {
        if (accept(item)) remember(item, [...path, index]);
      });
    }
  }
  if (typeof schema.$ref === "string") {
    const target = reader.resolve(schema.$ref, file);
    const stamp = `${target?.file}#${target?.name ?? ""}@${where}`;
    if (target && !seen.has(stamp)) {
      seen.add(stamp);
      walk(reader, target.schema, target.file, value, path, found, seen);
    }
  }
  for (const alternative of [...(schema.anyOf ?? []), ...(schema.oneOf ?? []), ...(schema.allOf ?? [])]) {
    walk(reader, alternative, file, value, path, found, seen);
  }
  if (Array.isArray(value)) {
    if (schema.items && typeof schema.items === "object") {
      value.forEach((item, index) => walk(reader, schema.items, file, item, [...path, index], found, seen));
    }
    return;
  }
  if (typeof value !== "object") return;
  const record = /** @type {Record<string, unknown>} */ (value);
  if (reader.refDefsOf(schema.propertyNames, file).length > 0) {
    for (const key of Object.keys(record)) {
      if (ID_RE.test(key)) found.set(`${JSON.stringify([...path, key])}key`, { value: key, path: [...path, key], target: "key" });
    }
  }
  for (const [key, child] of Object.entries(record)) {
    if (DECLARATION_KEYS.has(key) || EXAMPLE_KEYS.has(key)) continue;
    if (schema.properties && Object.hasOwn(schema.properties, key)) {
      walk(reader, schema.properties[key], file, child, [...path, key], found, seen);
      continue;
    }
    let matched = false;
    for (const [pattern, childSchema] of Object.entries(schema.patternProperties ?? {})) {
      if (!new RegExp(pattern, "u").test(key)) continue;
      matched = true;
      walk(reader, childSchema, file, child, [...path, key], found, seen);
    }
    if (!matched && schema.additionalProperties && typeof schema.additionalProperties === "object") {
      walk(reader, schema.additionalProperties, file, child, [...path, key], found, seen);
    }
  }
}

/** @param {string} kind */
const kindPhrase = (kind) => {
  const words = kind.replace(/-/g, " ");
  return `${/^[aeiou]/.test(words) ? "an" : "a"} ${words}`;
};

/**
 * Every typed reference the migration documents write in entity bodies and property values, and
 * addressed change targets, and property changes whose `entity_type` contradicts the id form of their target.
 *
 * @param {Array<{ relFile: string, data: unknown }>} documents
 * @param {SchemaReferenceReader} reader
 * @returns {{ references: BodyReference[], kindConflicts: Array<{ file: string, message: string }>,
 *   unknownPropertyKinds: Array<{ file: string, index: number, kind: string }>,
 *   changeTargets: Array<{ file: string, path: Array<string | number>, value: string, kind: string, conflicting: boolean }> }}
 */
export function readMigrationBodies(documents, reader) {
  /** @type {BodyReference[]} */
  const references = [];
  /** @type {Array<{ file: string, message: string }>} */
  const kindConflicts = [];
  /** @type {((target: string) => string | null) | null} */
  let kindOf = null;
  let targetKindOf = null;
  const changeTargets = [];
  const unknownPropertyKinds = [];
  for (const { relFile, data } of documents) {
    if (detectSchemaType(relFile) !== "migration" || !isRecord(data) || !isRecord(data.changes)) continue;
    const changes = data.changes;
    targetKindOf ??= kindOfTarget(reader, true);
    /** @param {unknown} change @param {string} collection @param {number} index */
    function recordTargets(change, collection, index) {
      if (!isRecord(change) || typeof change.target !== "string" || change.kind === "add") return;
      const targets = change.kind === "merge" ? change.target.split(",").map((target) => target.trim()) : [change.target];
      for (const value of targets) {
        const declared = typeof change.entity_type === "string" ? change.entity_type : null;
        const inferred = targetKindOf?.(value);
        const kind = collection === "properties" && declared !== null && !migrationKindOf(declared)
          ? inferred : declared ?? inferred;
        if (!kind || !migrationKindOf(kind)) continue;
        if (!ID_RE.test(value) && !(isDomainKeyRef(value) && (kind === "operation" || kind === "error"))) continue;
        const conflicting = Boolean(inferred && migrationKindOf(kind) !== migrationKindOf(inferred));
        // Existing property-value diagnostics already report this contradiction as an error.
        if (conflicting && collection === "properties" && VALUE_KINDS.has(change.kind) && change.value !== undefined
          && typeof change.property === "string" && Object.hasOwn(MIGRATION_KINDS, kind)) {
          kindOf ??= kindOfTarget(reader);
          const previousKind = kindOf(value);
          if (previousKind && migrationKindOf(kind) !== migrationKindOf(previousKind)) continue;
        }
        changeTargets.push({ file: relFile, path: ["changes", collection, index, "target"], value, kind, conflicting });
      }
    }
    /** @type {Map<string, BodyReferencePath>} */
    const found = new Map();
    if (Array.isArray(changes?.entities)) {
      changes.entities.forEach((/** @type {any} */ change, /** @type {number} */ index) => {
        recordTargets(change, "entities", index);
        const body = bodySchemaOf(reader, change?.entity_type);
        if (!body) return;
        for (const block of ["before", "after"]) {
          const content = change[block];
          if (content === undefined) continue;
          const parts = block === "after" && change.kind === "split" && Array.isArray(content)
            ? content.map((part, partIndex) => ({ part, path: ["changes", "entities", index, block, partIndex] }))
            : [{ part: content, path: ["changes", "entities", index, block] }];
          for (const { part, path } of parts) walk(reader, body.schema, body.file, part, path, found, new Set());
        }
      });
    }
    if (Array.isArray(changes?.properties)) {
      changes.properties.forEach((/** @type {any} */ change, /** @type {number} */ index) => {
        if (typeof change?.entity_type === "string" && !migrationKindOf(change.entity_type)) {
          unknownPropertyKinds.push({ file: relFile, index, kind: change.entity_type });
        }
        recordTargets(change, "properties", index);
        if (!change || !VALUE_KINDS.has(change.kind) || change.value === undefined) return;
        if (typeof change.target !== "string" || typeof change.property !== "string") return;
        kindOf ??= kindOfTarget(reader);
        const declared = typeof change.entity_type === "string" && Object.hasOwn(MIGRATION_KINDS, change.entity_type)
          ? change.entity_type
          : null;
        const inferred = kindOf(change.target);
        const conflicting = declared !== null
          && inferred !== null
          && MIGRATION_KINDS[declared].definition.join("#") !== MIGRATION_KINDS[inferred].definition.join("#");
        if (conflicting) {
          kindConflicts.push({
            file: relFile,
            message: `[${relFile}] changes.properties[${index}] (${change.kind} ${change.target}) names entity_type '${declared}', but ${change.target} has the id form of ${kindPhrase(inferred)}; the value is read as ${kindPhrase(inferred)}`,
          });
        }
        const kind = inferred ?? declared;
        const body = bodySchemaOf(reader, kind);
        if (!body) return;
        for (const reached of schemasAt(reader, body.schema, body.file, change.property.split("."))) {
          const schema = change.kind === "append" ? (reached.schema?.items ?? reached.schema) : reached.schema;
          walk(reader, schema, reached.file, change.value, ["changes", "properties", index, "value"], found, new Set());
        }
      });
    }
    if (Array.isArray(changes.relationships)) {
      changes.relationships.forEach((change, index) => {
        if (!isRecord(change)) return;
        const predicate = change.predicate;
        const endpointKinds = typeof predicate === "string" && Object.hasOwn(RELATIONSHIP_KINDS, predicate)
          ? RELATIONSHIP_KINDS[predicate] : undefined;
        for (const field of ["subject", "object", "new_object"]) {
          if (field === "new_object" && change.kind !== "redirect") continue;
          const value = change[field];
          if (typeof value !== "string") continue;
          const inferred = targetKindOf?.(value);
          const expected = field === "subject" ? endpointKinds?.subject : endpointKinds?.object;
          const kind = expected?.length === 1 ? expected[0] : inferred;
          if (!kind) continue;
          if (!ID_RE.test(value) && !(isDomainKeyRef(value) && (kind === "operation" || kind === "error"))) continue;
          const conflicting = Boolean(expected && inferred && !expected.includes(inferred));
          changeTargets.push({
            file: relFile, path: ["changes", "relationships", index, field], value,
            kind: conflicting ? expected?.join(" or ") ?? kind : kind, conflicting,
          });
        }
      });
    }
    for (const { value, path, target, keyedCollections } of found.values()) {
      const key = String([...path].reverse().find((segment) => typeof segment === "string") ?? "");
      references.push({
        key, value, loc: [relFile, ...displayPath(path)].join("."), file: relFile, source: { relFile, path, target },
        ...(keyedCollections ? { keyedCollections } : {}),
      });
    }
  }
  return { references, kindConflicts, changeTargets, unknownPropertyKinds };
}
