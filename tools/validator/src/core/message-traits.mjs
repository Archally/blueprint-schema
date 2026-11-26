// @ts-check
/**
 * Message traits and reusable HTTP headers, checked where a model uses them.
 *
 * A models file declares traits in `components.messageTraits` and reusable response headers in
 * `components.headers`. The trait map is open: an entry nothing references is accepted with any
 * content. An entry that a `message_traits` list references - on a domain document's root, on an
 * operation, or on an architecture channel - must have the shape of the models layer's
 * `message_trait` definition, and its `headers` must name an object schema. This module states
 * those rules as cross-reference errors.
 *
 * A reference that no declaration answers at all is reported by the generic reference walk
 * (`Missing reference ...`), because every `message_traits` item and every `header` is typed as a
 * reference in the schema. This module reports what that walk cannot see: an id declared in the
 * wrong section, a referenced trait of the wrong shape, a header model that is not an object, and
 * two context defaults for one bounded context.
 */

import { matchesModelRef, SECTION_TO_CATEGORY } from "./model-ref-match.mjs";
import { SCHEMA_BASE_URI } from "./schema-registry.mjs";

const TRAIT_DEFINITION = `${SCHEMA_BASE_URI}design/models.schema.yaml#/$defs/message_trait`;

/**
 * Serialize a source path `(relFile, pathSegments)` so semantic checks suppress a missing-reference
 * finding only when the generic reference walk already reported the exact same source path.
 *
 * @param {string} relFile
 * @param {Array<string | number>} pathSegments
 * @returns {string}
 */
function sourcePathKey(relFile, pathSegments) {
  return JSON.stringify([relFile, ...pathSegments]);
}

/**
 * @typedef {object} Declaration
 * @property {string} section the `components.*` key the entry sits under
 * @property {string} name the entry's key
 * @property {Record<string, unknown>} entry
 * @property {string} file
 */

/**
 * @typedef {object} TraitUse
 * @property {string} ref
 * @property {string} file
 * @property {string} where a readable subject and field path
 */

/**
 * Every component entry that declares an `x-model-id`, by that id, first declaration kept.
 * Duplicate ids are reported by the duplicate pass.
 *
 * @param {Array<{ relFile: string, data: any }>} parsedFiles
 * @returns {Map<string, Declaration>}
 */
function declarationsById(parsedFiles) {
  /** @type {Map<string, Declaration>} */
  const byId = new Map();
  for (const { relFile, data } of parsedFiles) {
    const sections = data?.components;
    if (!sections || typeof sections !== "object") continue;
    for (const [section, entries] of Object.entries(sections)) {
      if (!entries || typeof entries !== "object") continue;
      for (const [name, entry] of Object.entries(entries)) {
        if (!entry || typeof entry !== "object") continue;
        const id = entry["x-model-id"];
        if (typeof id !== "string") continue;
        if (byId.has(id)) continue;
        byId.set(id, { section, name, entry, file: relFile });
      }
    }
  }
  return byId;
}

/**
 * The model components a `model_ref` can address, with their content, so a header model's type can
 * be read once the reference resolves.
 *
 * @param {Array<{ relFile: string, data: any }>} parsedFiles
 */
function modelComponents(parsedFiles) {
  /** @type {Array<{ name: string, category: string, modelId: string | undefined, file: string, item: any }>} */
  const components = [];
  for (const { relFile, data } of parsedFiles) {
    const sections = data?.components;
    if (!sections || typeof sections !== "object") continue;
    for (const [section, category] of Object.entries(SECTION_TO_CATEGORY)) {
      const entries = sections[section];
      if (!entries || typeof entries !== "object") continue;
      for (const [name, item] of Object.entries(entries)) {
        const modelId = item && typeof item === "object" ? item["x-model-id"] : undefined;
        components.push({
          name,
          category,
          modelId: typeof modelId === "string" ? modelId : undefined,
          file: relFile,
          item,
        });
      }
    }
  }
  return components;
}

/** The bounded context of a document: its `scope:`, else its folder, else the model root. */
function contextOf(relFile, data) {
  if (typeof data?.scope === "string" && data.scope !== "") return data.scope;
  if (relFile.includes("/")) return relFile.slice(0, relFile.indexOf("/"));
  return "(model root)";
}

/**
 * Every `message_traits` list item the model states, with where it was written.
 *
 * @param {Array<{ relFile: string, schemaType: string | null, data: any }>} parsedFiles
 * @returns {TraitUse[]}
 */
function traitUses(parsedFiles) {
  /** @type {TraitUse[]} */
  const uses = [];
  const collect = (list, file, subject) => {
    if (!Array.isArray(list)) return;
    list.forEach((ref, index) => {
      if (typeof ref !== "string") return;
      uses.push({ ref, file, where: `${subject} message_traits[${index}]` });
    });
  };
  for (const { relFile, schemaType, data } of parsedFiles) {
    if (!data || typeof data !== "object") continue;
    if (schemaType === "domain") {
      collect(data.message_traits, relFile, `Context "${contextOf(relFile, data)}"`);
      const operations = data.operations && typeof data.operations === "object" ? data.operations : {};
      for (const [key, operation] of Object.entries(operations)) {
        collect(operation?.message_traits, relFile, `Operation "${key}" (${operation?.id ?? "no-id"})`);
      }
    }
    if (schemaType === "arch" && Array.isArray(data.channels)) {
      for (const channel of data.channels) {
        collect(channel?.message_traits, relFile, `Channel "${channel?.id ?? channel?.name ?? "no-id"}"`);
      }
    }
  }
  return uses;
}

/** The message a reference to an id in the wrong `components` section prints. */
function wrongSection(use, declaration, expected, noun) {
  return (
    `[${use.file}] ${use.where} names ${noun} '${use.ref}', but '${use.ref}' is declared under ` +
    `components.${declaration.section} in ${declaration.file}, not under components.${expected}.`
  );
}

/**
 * Check one referenced trait: its shape, and the object schema its `headers` names.
 *
 * @param {Declaration} trait
 * @param {string} id
 * @param {TraitUse} firstUse
 * @param {any} validateTrait compiled `message_trait` definition
 * @param {ReturnType<typeof modelComponents>} components
 * @param {Map<string, Declaration>} byId
 * @param {Set<string>} genericMissingPaths
 * @returns {string[]}
 */
function referencedTraitFindings(trait, id, firstUse, validateTrait, components, byId, genericMissingPaths) {
  const findings = [];
  const who = `[${trait.file}] Message trait "${trait.name}" (${id}), referenced by ${firstUse.file} ${firstUse.where},`;
  const headers = trait.entry.headers;
  if (headers === undefined) {
    findings.push(`${who} declares no headers model: a referenced trait names an object schema of components.schemas in \`headers\`.`);
  }
  if (!validateTrait(trait.entry)) {
    for (const error of validateTrait.errors ?? []) {
      if (error.keyword === "required" && error.params?.missingProperty === "headers") {
        continue;
      }
      const at = error.instancePath || "/";
      const extra = error.keyword === "additionalProperties" ? `: ${error.params?.additionalProperty}` : "";
      findings.push(`${who} does not have the message_trait shape: ${at} -> ${error.message}${extra}`);
    }
  }
  if (typeof headers !== "string" || headers.trim() === "") {
    return findings;
  }

  const matches = components.filter((component) => matchesModelRef(headers, component));
  const schema = matches.find((component) => component.category === "schema");
  if (!schema) {
    if (matches.length > 0) {
      findings.push(
        `${who} names headers model '${headers}', which is declared under components.${matches[0].category} ` +
        `in ${matches[0].file}; a headers model is an object schema of components.schemas.`,
      );
      return findings;
    }
    const declaration = byId.get(headers);
    if (declaration) {
      findings.push(
        `${who} names headers model '${headers}', which is declared under components.${declaration.section} ` +
        `in ${declaration.file}; a headers model is an object schema of components.schemas.`,
      );
      return findings;
    }
    if (!genericMissingPaths.has(sourcePathKey(trait.file, ["components", "messageTraits", trait.name, "headers"]))) {
      findings.push(`${who} names headers model '${headers}' and no entry of components.schemas answers it.`);
    }
    return findings;
  }
  const type = schema.item && typeof schema.item === "object" ? schema.item.type : undefined;
  if (type !== "object") {
    findings.push(
      `${who} names headers model '${headers}' (${schema.file}), which is not an object schema ` +
      `(type: ${type === undefined ? "not stated" : JSON.stringify(type)}); each header is a property of an object schema.`,
    );
  }
  return findings;
}

/**
 * Cross-reference errors for message traits and reusable headers, in a deterministic order: wrong
 * sections in the order the uses are written, then each referenced trait in the order it is first
 * used, then reusable header entries, then context defaults stated twice.
 *
 * @param {Array<{ relFile: string, schemaType: string | null, data: any }>} parsedFiles
 * @param {any} ajv the run's Ajv instance, with the schema line registered
 * @param {Array<{ source?: { relFile: string, path: Array<string | number> } }>} [missingReferences]
 * @returns {string[]}
 */
export function messageTraitFindings(parsedFiles, ajv, missingReferences = []) {
  const validateTrait = ajv.getSchema(TRAIT_DEFINITION);
  // A schema line without the definition declares no `message_traits` either, so nothing applies.
  if (!validateTrait) {
    return [];
  }

  const findings = [];
  const byId = declarationsById(parsedFiles);
  const components = modelComponents(parsedFiles);
  /** @type {Set<string>} */
  const genericMissingPaths = new Set();
  for (const missingEntry of missingReferences) {
    if (missingEntry?.source && Array.isArray(missingEntry.source.path)) {
      genericMissingPaths.add(sourcePathKey(missingEntry.source.relFile, missingEntry.source.path));
    }
  }

  /** @type {Map<string, TraitUse>} */
  const referenced = new Map();
  for (const use of traitUses(parsedFiles)) {
    const declaration = byId.get(use.ref);
    if (!declaration) {
      continue;
    }
    if (declaration.section !== "messageTraits") {
      findings.push(wrongSection(use, declaration, "messageTraits", "message trait"));
      continue;
    }
    if (!referenced.has(use.ref)) {
      referenced.set(use.ref, use);
    }
  }
  for (const [id, firstUse] of referenced) {
    const trait = /** @type {Declaration} */ (byId.get(id));
    findings.push(...referencedTraitFindings(trait, id, firstUse, validateTrait, components, byId, genericMissingPaths));
  }

  for (const { relFile, schemaType, data } of parsedFiles) {
    const headerEntries = data?.components?.headers;
    if (headerEntries && typeof headerEntries === "object") {
      for (const [name, entry] of Object.entries(headerEntries)) {
        const schema = entry?.schema;
        if (typeof schema !== "string" || schema.trim() === "") {
          continue;
        }
        if (components.some((component) => matchesModelRef(schema, component))) {
          continue;
        }
        const declaration = byId.get(schema);
        if (declaration) {
          findings.push(
            `[${relFile}] Header "${name}" (${entry?.["x-model-id"] ?? "no-id"}) has \`schema: ${schema}\`, ` +
            `which is declared under components.${declaration.section} in ${declaration.file}, ` +
            `not under a value model section (components.schemas, components.x-field, or components.x-parameter).`,
          );
          continue;
        }
        if (genericMissingPaths.has(sourcePathKey(relFile, ["components", "headers", name, "schema"]))) {
          continue;
        }
        findings.push(
          `[${relFile}] Header "${name}" (${entry?.["x-model-id"] ?? "no-id"}) has \`schema: ${schema}\` ` +
          `and no model component answers it.`,
        );
      }
    }
    if (schemaType !== "domain" || !data?.operations || typeof data.operations !== "object") continue;
    for (const [key, operation] of Object.entries(data.operations)) {
      for (const response of Array.isArray(operation?.responses) ? operation.responses : []) {
        for (const header of Array.isArray(response?.headers) ? response.headers : []) {
          if (typeof header?.header !== "string") continue;
          const declaration = byId.get(header.header);
          if (!declaration || declaration.section === "headers") continue;
          const use = {
            ref: header.header,
            file: relFile,
            where: `Operation "${key}" (${operation?.id ?? "no-id"}) responses[${response?.code ?? "?"}].headers[${header.name ?? "?"}].header`,
          };
          findings.push(wrongSection(use, declaration, "headers", "reusable header"));
        }
      }
    }
  }

  /** @type {Map<string, string[]>} */
  const rootLists = new Map();
  for (const { relFile, schemaType, data } of parsedFiles) {
    if (schemaType !== "domain" || !Array.isArray(data?.message_traits)) continue;
    const context = contextOf(relFile, data);
    const files = rootLists.get(context) ?? [];
    files.push(relFile);
    rootLists.set(context, files);
  }
  for (const [context, files] of rootLists) {
    if (files.length < 2) continue;
    findings.push(
      `Bounded context "${context}" states message_traits on the root of ${files.length} domain documents ` +
      `(${files.join(", ")}); the context default is stated in one domain document.`,
    );
  }

  return findings;
}
