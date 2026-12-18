// @ts-check
import { sourceWarning } from "./declaration-integrity.mjs";
import { detectSchemaType } from "./schema-types.mjs";
import { isRecord } from "./record.mjs";

const RULE = "concept-mapping-integrity";

/** @param {string} file @param {Array<string | number>} path */
export function isConceptPropertyMapReference(file, path) {
  return path.length === 8 && path[0] === "components" && path[1] === "schemas"
    && path[3] === "represents" && typeof path[4] === "number" && path[5] === "mapping" && path[6] === "property_map"
    && detectSchemaType(file) === "models";
}

/** @param {import("./cross-references.mjs").ModelDocument[]} documents */
export function conceptMappingWarnings(documents) {
  const concepts = new Map();
  for (const { relFile, data } of documents) {
    if (detectSchemaType(relFile) !== "concepts" || !isRecord(data) || !Array.isArray(data.concepts)) continue;
    for (const concept of data.concepts) {
      if (typeof concept?.id !== "string") continue;
      const declarations = concepts.get(concept.id) ?? [];
      declarations.push(concept);
      concepts.set(concept.id, declarations);
    }
  }

  const warnings = [];
  for (const { relFile, data } of documents) {
    if (detectSchemaType(relFile) !== "models" || !isRecord(data) || !isRecord(data.components?.schemas)) continue;
    for (const [modelKey, schema] of Object.entries(data.components.schemas)) {
      if (!Array.isArray(schema?.represents)) continue;
      schema.represents.forEach((representation, index) => {
        const mapping = representation?.mapping;
        if (!isRecord(mapping)) return;
        const path = ["components", "schemas", modelKey, "represents", index, "mapping", "property_map"];
        const entries = isRecord(mapping.property_map) ? Object.entries(mapping.property_map) : [];
        const strategy = mapping.strategy ?? "same-names";
        if (strategy === "same-names" && entries.length > 0) {
          warnings.push(sourceWarning(relFile, RULE, path, "A same-names mapping cannot also declare explicit property pairs"));
        }
        if (strategy !== "property-map") return;
        if (entries.length === 0) {
          warnings.push(sourceWarning(relFile, RULE, path, "The property-map strategy requires at least one property pair"));
          return;
        }
        const declarations = concepts.get(representation.concept) ?? [];
        // The ordinary concept reference and duplicate checks own missing and ambiguous concepts.
        const concept = declarations.length === 1 ? declarations[0] : null;
        const attributes = isRecord(concept?.attributes) ? Object.values(concept.attributes) : [];
        const attributeIds = new Set(attributes.map((attribute) => attribute?.id));
        for (const [property, target] of entries) {
          if (isRecord(schema.properties) && !Object.hasOwn(schema.properties, property)) {
            warnings.push(sourceWarning(relFile, RULE, [...path, property],
              `Model '${modelKey}' declares no source property '${property}'`, "key"));
          }
          if (concept && typeof target === "string" && !attributeIds.has(target)) {
            warnings.push(sourceWarning(relFile, RULE, [...path, property],
              `Attribute '${target}' is absent from represented concept '${representation.concept}'`));
          }
        }
      });
    }
  }
  return warnings;
}
