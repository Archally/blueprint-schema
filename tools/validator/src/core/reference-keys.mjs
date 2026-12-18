// @ts-check
/**
 * Which keys hold a typed reference - read off the schema, never kept by hand.
 *
 * A reference key is a property the schema types as a metamodel `*_ref`, and the schema is the only
 * place that fact is stated - so the set is derived from the schema tree a run validates against,
 * never listed by hand. A list is a second statement of what the schema already says, and the two
 * drift: a key the schema types and the list omits is a reference the walk never resolves, and a
 * model can then carry a dangling one and validate clean.
 *
 * Derived per schema tree, so a v2.6 run resolves the keys v2.6 declares and nothing newer.
 *
 * ## Why a key is qualified by its parent
 *
 * `team` under `owned_by` is a `team_ref`. `team` under `resource_owner` is a free-form team NAME
 * with no pattern at all. A key-only answer cannot hold both, so the derivation records the pair -
 * `owned_by/team` is a reference, `resource_owner/team` is not - because that is the shape the
 * schema states. Arrays are transparent: an item's parent is the key that held the array, so
 * `activities/entry_operation` reads the way an author writes it.
 *
 * ## What counts as a reference definition
 *
 * A `$defs` entry whose name ends in `_ref` and whose value is constrained by a pattern, directly or
 * as an `anyOf`/`oneOf` of patterns. That excludes `tracker_ref` (an external locator with no
 * pattern) and `code_refs` (an array of objects). The typed-id shape is enforced at walk time by
 * `ID_RE`, so a key derived here whose value is not id-shaped is left alone.
 *
 * ## A map's KEYS can be references too
 *
 * A per-environment configuration block is an object keyed by the environment it configures, and
 * one of the legal key forms is a typed id. Nothing about a key's own text says whether it is meant
 * to point at an entity - `production` and `ENV001` are both just keys - so the only place that can
 * say so is the schema, through `propertyNames`. A property whose `propertyNames` resolves to a
 * reference definition is recorded as a KEY reference, separately from the value pairs, and the
 * walk then reads its map's keys the way it reads a value. Same rule at walk time: a key that is not
 * id-shaped is a name, and a name is not a reference.
 */

import { schemaIdBands } from "./id-bands.mjs";

/** Names of the two definitions that also accept the `scope:key` form. */
const KEYED_REF_DEFS = new Set(["operation_ref", "error_ref"]);

/**
 * Reference definitions matched by exact schema path rather than immediate `parent/key` pair,
 * so open maps (`components.messageTraits`, `components.operationTraits`) keep their prior verdict
 * and dynamic map entries (`operations.<key>.message_traits`) resolve bare ids at their exact path.
 */
const EXACT_PATH_REF_DEFS = new Set(["header_ref", "message_trait_ref"]);

/**
 * `parent/key` pairs matched by exact schema path, whatever definition they are typed as.
 *
 * `executed_by/team` is a `team_ref` only where a migration document, a register entry or a tracked
 * entry declares `executed_by`. The same two words inside an open bag (`migration.properties`) are
 * free metadata, so a pair match would turn a value nobody declared as a reference into one.
 */
const EXACT_PATH_REF_PAIRS = new Set(["executed_by/team"]);

/** Keys that DECLARE an id rather than reference one, wherever the schema types them. */
const DECLARATION_KEYS = new Set(["id", "x-model-id"]);

const DEFS_REF = /^([^#]*)#\/\$defs\/([A-Za-z0-9_-]+)$/;

/**
 * @typedef {object} ExactReferencePath
 * @property {string} schemaFile
 * @property {string[]} segments
 * @property {Set<string>} defs
 */

/**
 * @typedef {object} ReferenceKeys
 * @property {Map<string, Set<string>>} pairs `parent/key` -> the reference definitions it is typed as
 * @property {Set<string>} keys every key that is a reference under at least one parent or path
 * @property {ReadonlyMap<string, { pattern: string, where: string }>} declaredIdBands
 * @property {(parent: string, key: string) => boolean} isReference
 * @property {(schemaFile: string | null, sourcePath: Array<string | number>, key: string, parent: string) => boolean} isReferenceAt
 * @property {(parent: string, key: string) => Set<string>} defsOf
 * @property {(schemaFile: string | null, sourcePath: Array<string | number>, key: string, parent: string) => Set<string>} defsOfAt
 * @property {(parent: string, key: string) => boolean} acceptsKeyedForm the `scope:key` shape is legal here
 * @property {(schemaFile: string | null, sourcePath: Array<string | number>, key: string, parent: string) => boolean} acceptsKeyedFormAt
 * @property {(parent: string, key: string) => boolean} isKeyReference this property is a map whose KEYS may be references
 * @property {SchemaReferenceReader} schema the same tree read at a schema position, for bodies the
 *   document schema leaves open
 */

/**
 * Derive the reference keys a schema tree declares.
 *
 * @param {Map<string, any>} registry schema documents keyed by path relative to the schema root,
 *   POSIX separators - the shape `loadSchemaRegistry` returns.
 * @returns {ReferenceKeys}
 */
export function deriveReferenceKeys(registry) {
  /** @type {Map<string, Set<string>>} */
  const pairs = new Map();
  /** `parent/key` -> the reference definitions this map's KEYS may take. */
  const keyPairs = new Map();
  /** @type {Set<string>} */
  const keys = new Set();
  /** @type {Map<string, ExactReferencePath>} */
  const exactPathsByKey = new Map();

  const schemaReader = schemaReferenceReader(registry);
  const { resolve, refDefsOf } = schemaReader;

  /** Walk one object-shaped schema, recording every property under `parent` and `schemaPath`. */
  const descend = (schema, parent, fromFile, rootFile, schemaPath, visited) => {
    if (!schema || typeof schema !== "object") {
      return;
    }
    if (typeof schema.$ref === "string") {
      const target = resolve(schema.$ref, fromFile);
      if (!target) {
        return;
      }
      const stamp = `${target.file}#${target.name ?? ""}@${parent}`;
      if (visited.has(stamp)) {
        return;
      }
      visited.add(stamp);
      descend(target.schema, parent, target.file, rootFile, schemaPath, visited);
      return;
    }
    for (const [key, property] of Object.entries(schema.properties ?? {})) {
      const defs = refDefsOf(property, fromFile);
      if (defs.length > 0 && !DECLARATION_KEYS.has(key)) {
        keys.add(key);
        const exactPair = EXACT_PATH_REF_PAIRS.has(`${parent}/${key}`);
        const exactDefs = defs.filter((definition) => exactPair || EXACT_PATH_REF_DEFS.has(definition));
        const pairDefs = defs.filter((definition) => !exactPair && !EXACT_PATH_REF_DEFS.has(definition));
        if (pairDefs.length > 0) {
          const pairKey = `${parent}/${key}`;
          const set = pairs.get(pairKey) ?? new Set();
          for (const definition of pairDefs) {
            set.add(definition);
          }
          pairs.set(pairKey, set);
        }
        if (exactDefs.length > 0) {
          const segments = [...schemaPath, key];
          const exactKey = `${rootFile}:${segments.join("/")}`;
          const existing = exactPathsByKey.get(exactKey);
          if (existing) {
            for (const definition of exactDefs) {
              existing.defs.add(definition);
            }
          } else {
            exactPathsByKey.set(exactKey, {
              schemaFile: rootFile,
              segments,
              defs: new Set(exactDefs),
            });
          }
        }
      }
      const keyDefs = refDefsOf(property?.propertyNames, fromFile);
      if (keyDefs.length > 0) {
        const pairKey = `${parent}/${key}`;
        const set = keyPairs.get(pairKey) ?? new Set();
        for (const definition of keyDefs) {
          set.add(definition);
        }
        keyPairs.set(pairKey, set);
      }
      descend(property, key, fromFile, rootFile, [...schemaPath, key], visited);
    }
    // Arrays are transparent, map values sit under a wildcard segment, and every alternative of a
    // union describes the same instance position.
    if (schema.items) {
      descend(schema.items, parent, fromFile, rootFile, schemaPath, visited);
    }
    if (schema.additionalProperties && typeof schema.additionalProperties === "object") {
      descend(schema.additionalProperties, parent, fromFile, rootFile, [...schemaPath, "*"], visited);
    }
    for (const value of Object.values(schema.patternProperties ?? {})) {
      descend(value, parent, fromFile, rootFile, [...schemaPath, "*"], visited);
    }
    for (const alternative of [...(schema.anyOf ?? []), ...(schema.oneOf ?? []), ...(schema.allOf ?? [])]) {
      descend(alternative, parent, fromFile, rootFile, schemaPath, visited);
    }
  };

  for (const [file, schema] of registry) {
    descend(schema, "", file, file, [], new Set());
  }

  const exactPaths = [...exactPathsByKey.values()];
  const matchExactPath = (schemaFile, sourcePath, key) => {
    if (exactPaths.length === 0) {
      return null;
    }
    const pathSegments = [];
    for (const segment of sourcePath) {
      if (typeof segment === "string") {
        pathSegments.push(segment);
      }
    }
    pathSegments.push(key);
    for (const entry of exactPaths) {
      if (schemaFile !== null && entry.schemaFile !== schemaFile) {
        continue;
      }
      if (entry.segments.length !== pathSegments.length) {
        continue;
      }
      let matched = true;
      for (let index = 0; index < entry.segments.length; index += 1) {
        if (entry.segments[index] !== "*" && entry.segments[index] !== pathSegments[index]) {
          matched = false;
          break;
        }
      }
      if (matched) {
        return entry;
      }
    }
    return null;
  };

  const empty = new Set();
  const defsOf = (parent, key) => pairs.get(`${parent}/${key}`) ?? empty;
  const defsOfAt = (schemaFile, sourcePath, key, parent) =>
    matchExactPath(schemaFile, sourcePath, key)?.defs ?? defsOf(parent, key);
  const admitsKeyedForm = (definitions) => [...definitions].some((definition) => KEYED_REF_DEFS.has(definition));
  let declaredIdBands;
  return {
    pairs,
    keys,
    get declaredIdBands() {
      return declaredIdBands ??= schemaIdBands(registry);
    },
    isReference: (parent, key) => pairs.has(`${parent}/${key}`),
    isReferenceAt: (schemaFile, sourcePath, key, parent) => {
      if (matchExactPath(schemaFile, sourcePath, key)) {
        return true;
      }
      return pairs.has(`${parent}/${key}`);
    },
    defsOf,
    defsOfAt,
    acceptsKeyedForm: (parent, key) => admitsKeyedForm(defsOf(parent, key)),
    acceptsKeyedFormAt: (schemaFile, sourcePath, key, parent) => admitsKeyedForm(defsOfAt(schemaFile, sourcePath, key, parent)),
    isKeyReference: (parent, key) => keyPairs.has(`${parent}/${key}`),
    schema: schemaReader,
  };
}

/**
 * @typedef {object} SchemaReferenceReader
 * @property {(file: string) => boolean} hasFile the tree holds this schema document
 * @property {(ref: string, fromFile: string) => { file: string, name: string | null, schema: any } | null} resolve
 *   a `$ref` string read from `fromFile`, to the document or definition it names
 * @property {(schema: any, fromFile: string) => string[]} refDefsOf the reference definitions a property
 *   schema resolves to, through arrays and alternatives; empty when it holds no typed reference
 * @property {(file: string, path: Array<string | number>, value: string, document?: unknown) => Set<string>} definitionsAt
 *   the matching reference definitions at an instance value, plus release_target for its label arm
 */

/**
 * Read a schema tree's reference definitions at a schema position.
 *
 * `deriveReferenceKeys` answers by parent and key, for documents the schema describes from their
 * root. A migration's entity body has the shape of one definition, written where the migration
 * schema leaves the shape open, so it is read by walking that definition beside the body
 * (`migration-body-references.mjs`). Both read the tree through this one reader.
 *
 * @param {Map<string, any>} registry schema documents keyed by path relative to the schema root
 * @returns {SchemaReferenceReader}
 */
export function schemaReferenceReader(registry) {
  const refDefNames = collectReferenceDefinitions(registry);
  const metamodel = registry.get("metamodel.schema.yaml")?.$defs;
  const actor = registry.get("design/concepts.schema.yaml")?.$defs?.actor;
  const validation = registry.get("governance/test-cases.schema.yaml")?.$defs?.validates_refs;
  // These two legacy fields inline their typed alternatives. Keep their authored patterns as
  // the admission gate and identify the permitted target families for resolution.
  const inlineDefinitions = new Map([
    [actor?.properties?.interactions?.items?.properties?.target, ["concept_ref", "operation_ref"]],
    [validation?.properties?.ownership?.items, ["party_ref", "department_ref", "team_ref"]],
  ]);

  /** Resolve a `$ref` string from `fromFile` to `{ file, name, schema }`, or null. */
  const resolve = (ref, fromFile) => {
    const match = DEFS_REF.exec(ref);
    if (!match) {
      const file = normalise(fromFile, ref);
      const schema = registry.get(file);
      return schema ? { file, name: null, schema } : null;
    }
    const file = match[1] ? normalise(fromFile, match[1]) : fromFile;
    const schema = registry.get(file)?.$defs?.[match[2]];
    return schema ? { file, name: match[2], schema } : null;
  };

  /** The reference definitions a property schema resolves to, through arrays and alternatives. */
  const refDefsOf = (schema, fromFile) => {
    if (!schema || typeof schema !== "object") {
      return [];
    }
    if (typeof schema.$ref === "string") {
      const target = resolve(schema.$ref, fromFile);
      if (!target || !target.name) {
        return [];
      }
      const qualified = `${target.file}#${target.name}`;
      return refDefNames.has(qualified) ? [target.name] : [];
    }
    const found = [];
    for (const alternative of [...(schema.anyOf ?? []), ...(schema.oneOf ?? [])]) {
      found.push(...refDefsOf(alternative, fromFile));
    }
    if (schema.type === "array" || schema.items) {
      found.push(...refDefsOf(schema.items, fromFile));
    }
    return found;
  };

  // Only rule out arms contradicted by discriminator values present in the instance.
  // A partial model can be invalid for other reasons and still hold a reference.
  const permitsDiscriminator = (schema, fromFile, instance, seen = new Set(), inspectProperties = true) => {
    if (!schema || typeof schema !== "object" || instance === undefined || seen.has(schema)) return true;
    if (Object.hasOwn(schema, "const") && schema.const !== instance) return false;
    if (Array.isArray(schema.enum) && !schema.enum.includes(instance)) return false;
    seen.add(schema);
    try {
      const target = typeof schema.$ref === "string" ? resolve(schema.$ref, fromFile) : null;
      if (target && !permitsDiscriminator(target.schema, target.file, instance, seen, inspectProperties)) return false;
      for (const constraint of schema.allOf ?? []) {
        if (!permitsDiscriminator(constraint, fromFile, instance, seen, inspectProperties)) return false;
      }
      if (inspectProperties && instance !== null && typeof instance === "object") {
        for (const [key, property] of Object.entries(schema.properties ?? {})) {
          if (!Object.hasOwn(instance, key)) continue;
          if (!permitsDiscriminator(property, fromFile, instance[key], new Set(), false)) return false;
        }
      }
      return true;
    } finally {
      seen.delete(schema);
    }
  };

  /** @type {SchemaReferenceReader["definitionsAt"]} */
  const definitionsAt = (file, path, value, document) => {
    const definitions = new Set();
    const visited = new Map();
    const instances = [document];
    for (const segment of path) {
      const instance = instances.at(-1);
      instances.push(instance && typeof instance === "object" && Object.hasOwn(instance, segment) ? instance[segment] : undefined);
    }
    const visit = (schema, fromFile, offset) => {
      if (!schema || typeof schema !== "object") return;
      const positions = visited.get(schema) ?? new Set();
      if (positions.has(offset)) return;
      positions.add(offset);
      visited.set(schema, positions);

      const inline = inlineDefinitions.get(schema);
      if (offset === path.length && inline && matchesPattern(schema, value)) {
        for (const definition of inline) {
          if (matchesPattern(metamodel?.[definition], value)) definitions.add(definition);
        }
      }
      if (typeof schema.$ref === "string") {
        const target = resolve(schema.$ref, fromFile);
        if (target) {
          if (offset === path.length) {
            if (target.file === "metamodel.schema.yaml" && target.name === "release_target") {
              definitions.add(target.name);
            }
            if (refDefNames.has(`${target.file}#${target.name}`) && matchesPattern(target.schema, value)) {
              definitions.add(target.name);
            }
          }
          visit(target.schema, target.file, offset);
        }
      }
      for (const alternative of [...(schema.anyOf ?? []), ...(schema.oneOf ?? [])]) {
        if (permitsDiscriminator(alternative, fromFile, instances[offset])) visit(alternative, fromFile, offset);
      }
      for (const constraint of schema.allOf ?? []) visit(constraint, fromFile, offset);
      if (offset === path.length) return;
      const segment = path[offset];
      if (typeof segment === "number") {
        visit(schema.items, fromFile, offset + 1);
        return;
      }
      let matched = Object.hasOwn(schema.properties ?? {}, segment);
      if (matched) visit(schema.properties[segment], fromFile, offset + 1);
      for (const [pattern, child] of Object.entries(schema.patternProperties ?? {})) {
        if (!new RegExp(pattern, "u").test(segment)) continue;
        visit(child, fromFile, offset + 1);
        matched = true;
      }
      if (!matched) visit(schema.additionalProperties, fromFile, offset + 1);
    };
    visit(registry.get(file), file, 0);
    return definitions;
  };

  return { hasFile: (file) => registry.has(file), resolve, refDefsOf, definitionsAt };
}

function matchesPattern(definition, value) {
  if (!definition || typeof definition !== "object") return false;
  if (typeof definition.pattern === "string" && new RegExp(definition.pattern, "u").test(value)) return true;
  return [...(definition.anyOf ?? []), ...(definition.oneOf ?? [])].some((alternative) => matchesPattern(alternative, value));
}

/**
 * Every `$defs` entry across the tree that IS a typed reference, as `file#name`.
 *
 * Name and shape both, because the name alone admits `tracker_ref` and `code_refs`, neither of
 * which holds an in-model typed id.
 */
function collectReferenceDefinitions(registry) {
  const names = new Set();
  for (const [file, schema] of registry) {
    for (const [name, definition] of Object.entries(schema?.$defs ?? {})) {
      if (!/_refs?$/.test(name)) continue;
      if (isPatterned(definition)) names.add(`${file}#${name}`);
    }
  }
  return names;
}

function isPatterned(definition) {
  if (!definition || typeof definition !== "object") return false;
  if (typeof definition.pattern === "string") return true;
  const alternatives = definition.anyOf ?? definition.oneOf;
  return Array.isArray(alternatives) && alternatives.some((alternative) => isPatterned(alternative));
}

/** Resolve `target` (a relative schema path) against the directory of `fromFile`, POSIX. */
function normalise(fromFile, target) {
  const base = fromFile.includes("/") ? fromFile.slice(0, fromFile.lastIndexOf("/")).split("/") : [];
  const segments = [...base];
  for (const part of target.split("/")) {
    if (part === "..") segments.pop();
    else if (part !== "." && part !== "") segments.push(part);
  }
  return segments.join("/");
}
