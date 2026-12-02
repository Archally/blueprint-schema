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
import { MIGRATION_KINDS } from "./migration-kinds.mjs";
import { ID_RE, KEYED_REF_RE } from "./references.mjs";
import { detectSchemaType } from "./schema-types.mjs";

/** Definitions that also accept the `scope:key` form. */
const KEYED_REF_DEFS = new Set(["operation_ref", "error_ref"]);

/** Keys that declare an id rather than reference one. */
const DECLARATION_KEYS = new Set(["id", "x-model-id"]);

/** Keys whose values illustrate a shape. */
const EXAMPLE_KEYS = new Set(["example", "examples"]);

/** The property-change kinds that write a value. */
const VALUE_KINDS = new Set(["set", "append"]);

/**
 * @typedef {import("./reference-keys.mjs").SchemaReferenceReader} SchemaReferenceReader
 * @typedef {{ key: string, value: string, loc: string, file: string, source: { relFile: string, path: Array<string | number>, target: "value" | "key" } }} BodyReference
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
 * @returns {(target: string) => string | null}
 */
function kindOfTarget(reader) {
  /** @type {Array<{ kind: string, pattern: RegExp, definition: string }>} */
  const forms = [];
  for (const kind of Object.keys(MIGRATION_KINDS)) {
    const body = bodySchemaOf(reader, kind);
    const id = body?.schema?.properties?.id;
    if (!id || typeof id !== "object") continue;
    let pattern = typeof id.pattern === "string" ? id.pattern : null;
    if (!pattern && typeof id.$ref === "string") {
      const target = reader.resolve(id.$ref, body.file);
      pattern = typeof target?.schema?.pattern === "string" ? target.schema.pattern : null;
    }
    if (!pattern) continue;
    forms.push({ kind, pattern: new RegExp(pattern, "u"), definition: MIGRATION_KINDS[kind].definition.join("#") });
  }
  return (target) => {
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
 * @param {Map<string, { value: string, path: Array<string | number>, target: "value" | "key" }>} found
 * @param {Set<string>} seen
 */
function walk(reader, schema, file, value, path, found, seen) {
  if (!schema || typeof schema !== "object" || value === null || value === undefined) return;
  const where = JSON.stringify(path);
  const definitions = reader.refDefsOf(schema, file);
  if (definitions.length > 0) {
    const keyed = definitions.some((definition) => KEYED_REF_DEFS.has(definition));
    const accept = (/** @type {unknown} */ candidate) =>
      typeof candidate === "string" && (ID_RE.test(candidate) || (keyed && KEYED_REF_RE.test(candidate)));
    if (accept(value)) {
      found.set(`${where}value`, { value: /** @type {string} */ (value), path, target: "value" });
    } else if (Array.isArray(value)) {
      value.forEach((item, index) => {
        if (accept(item)) found.set(`${JSON.stringify([...path, index])}value`, { value: item, path: [...path, index], target: "value" });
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
 * every property change whose `entity_type` contradicts the id form of its target.
 *
 * @param {Array<{ relFile: string, data: unknown }>} documents
 * @param {SchemaReferenceReader} reader
 * @returns {{ references: BodyReference[], kindConflicts: Array<{ file: string, message: string }> }}
 */
export function readMigrationBodies(documents, reader) {
  /** @type {BodyReference[]} */
  const references = [];
  /** @type {Array<{ file: string, message: string }>} */
  const kindConflicts = [];
  /** @type {((target: string) => string | null) | null} */
  let kindOf = null;
  for (const { relFile, data } of documents) {
    if (detectSchemaType(relFile) !== "migration" || !data || typeof data !== "object") continue;
    const changes = /** @type {any} */ (data).changes;
    /** @type {Map<string, { value: string, path: Array<string | number>, target: "value" | "key" }>} */
    const found = new Map();
    if (Array.isArray(changes?.entities)) {
      changes.entities.forEach((/** @type {any} */ change, /** @type {number} */ index) => {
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
    for (const { value, path, target } of found.values()) {
      const key = String([...path].reverse().find((segment) => typeof segment === "string") ?? "");
      references.push({ key, value, loc: [relFile, ...displayPath(path)].join("."), file: relFile, source: { relFile, path, target } });
    }
  }
  return { references, kindConflicts };
}
