// @ts-check
import { detectSchemaType } from "./schema-types.mjs";
import { indexOperationKeys } from "./operation-keys.mjs";
import { createBranchAnchorLookup } from "./branch-anchors.mjs";

const COLLECTION_BY_REFERENCE = new Map([
  ["operation_ref", "operations"],
  ["error_ref", "errors"],
]);

/** @param {Iterable<string>} definitions */
export function keyedCollections(definitions) {
  const collections = [];
  for (const definition of definitions) {
    const collection = COLLECTION_BY_REFERENCE.get(definition);
    if (collection) collections.push(collection);
  }
  return collections;
}

/** @param {string} relFile */
export function folderScopeOf(relFile) {
  const segments = relFile.replace(/\\/g, "/").split("/");
  return segments.length > 1 ? segments[0] : null;
}

/** @typedef {import("./cross-references.mjs").SourceLocator} SourceLocator */
/** @typedef {import("./cross-references.mjs").ModelDocument} ModelDocument */
/** @typedef {{ collection: string, source: SourceLocator }} KeyedDeclaration */
/** @typedef {{ file: string, rule: string, message: string, source: SourceLocator }} DeclarationWarning */

/** @param {ModelDocument[]} documents */
export function indexKeyedDeclarations(documents) {
  /** @type {Map<string, KeyedDeclaration[]>} */
  const errors = new Map();
  /** @type {Array<{ file: string, scope: unknown, key: string, declaration: KeyedDeclaration }>} */
  const operationEntries = [];
  for (const { relFile, data } of documents) {
    if (detectSchemaType(relFile) !== "domain" || !data || typeof data !== "object") continue;
    const record = /** @type {Record<string, unknown>} */ (data);
    const scope = typeof record.scope === "string" ? record.scope : folderScopeOf(relFile);
    for (const collection of COLLECTION_BY_REFERENCE.values()) {
      const entries = record[collection];
      if (!entries || typeof entries !== "object" || Array.isArray(entries)) continue;
      for (const key of Object.keys(entries)) {
        /** @type {KeyedDeclaration} */
        const declaration = { collection, source: { relFile, path: [collection, key], target: "key" } };
        if (collection === "operations") {
          operationEntries.push({ file: relFile, scope: record.scope, key, declaration });
        } else if (scope) {
          const alias = `${scope}:${key}`;
          const claims = errors.get(alias) ?? [];
          claims.push(declaration);
          errors.set(alias, claims);
        }
      }
    }
  }
  return { errors, operations: indexOperationKeys(operationEntries) };
}

/**
 * Operation aliases participate only when the field admits operations. Keep other known
 * declarations available so a wrong-kind reference still gets its existing diagnostic.
 * @param {ReturnType<typeof indexKeyedDeclarations>} index
 * @param {string} alias
 * @param {string[] | undefined} expected
 */
export function keyedDeclarationsFor(index, alias, expected) {
  const operationTier = expected?.includes("operations") ? index.operations.effective : index.operations.canonical;
  const operations = operationTier.get(alias);
  const errors = index.errors.get(alias);
  return operations && errors ? [...operations, ...errors] : operations ?? errors;
}

/** @param {SourceLocator} source */
function declarationLocation(source) {
  return `${source.relFile}#/${source.path.join("/")}`;
}

/** @param {ReturnType<typeof indexKeyedDeclarations>} index */
export function duplicateKeyedDeclarations({ errors, operations }) {
  /** @type {DeclarationWarning[]} */
  const warnings = [];
  for (const index of [operations.canonical, errors]) {
    for (const [alias, matches] of index) {
      if (matches.length < 2) continue;
      const { source, collection } = matches[0];
      const rule = "duplicate-keyed-declaration";
      warnings.push({
        file: source.relFile, rule, source,
        message: `[${rule}] '${alias}' has multiple declarations in ${collection}: ${matches.map((match) => declarationLocation(match.source)).sort().join(", ")}`,
      });
    }
  }
  return warnings;
}

/**
 * An empty catalog entry leaves the existing missing-reference error to the caller.
 * @param {KeyedDeclaration[]} declarations
 * @param {{ file: string, loc: string, value: string, source: SourceLocator, keyedCollections?: string[] }} reference
 * @returns {DeclarationWarning | null}
 */
export function keyedReferenceWarning(declarations, { file, loc, value, source, keyedCollections: expected }) {
  const matches = declarations.filter((declaration) => !expected?.length || expected.includes(declaration.collection));
  if (matches.length === 1) return null;
  const rule = matches.length > 1 ? "keyed-reference-ambiguous" : "keyed-reference-wrong-kind";
  const candidates = matches.length > 1 ? matches : declarations;
  const locations = candidates.map((match) => declarationLocation(match.source)).sort().join(", ");
  const message = matches.length > 1
    ? `'${value}' at ${loc} has multiple matching declarations: ${locations}`
    : `'${value}' at ${loc} expects ${expected?.join(" or ")}, but is declared at ${locations}`;
  return { file, rule, source, message: `[${rule}] ${message}` };
}

/** @param {ModelDocument[]} documents @returns {DeclarationWarning[]} */
export function multipleVisionWarnings(documents) {
  const files = documents.filter(({ relFile, data }) =>
    detectSchemaType(relFile) === "motivation" && data && typeof data === "object" && Object.hasOwn(data, "vision"),
  ).map(({ relFile }) => relFile).sort();
  if (files.length < 2) return [];
  const file = files[0];
  const rule = "model-multiple-visions";
  return [{
    file, rule, source: { relFile: file, path: ["vision"], target: "key" },
    message: `[${rule}] A model permits one vision. Declarations: ${files.map((relFile) => `${relFile}#/vision`).join(", ")}`,
  }];
}

const OPERATION_PREFIXES = new Map([
  ["command", "CMD"],
  ["event", "EVT"],
  ["query", "QRY"],
  ["document", "DOC"],
]);
const OPERATION_ID = /^(?:[a-z][a-z0-9-]*\.)?(CMD|EVT|QRY|DOC)\d{3,}$/;

/** @param {string} file @param {string} rule @param {SourceLocator["path"]} path @param {string} message @param {SourceLocator["target"]} [target] */
export function sourceWarning(file, rule, path, message, target = "value") {
  /** @type {DeclarationWarning} */
  const warning = {
    file, rule, source: { relFile: file, path, target },
    message: `[${rule}] [${file}#/${path.join("/")}] ${message}`,
  };
  return warning;
}

/** @param {string} file @param {any} operations */
export function operationIdKindWarnings(file, operations) {
  if (!operations || typeof operations !== "object" || Array.isArray(operations)) return [];
  const warnings = [];
  for (const [key, operation] of Object.entries(operations)) {
    if (typeof operation?.id !== "string") continue;
    const match = OPERATION_ID.exec(operation.id);
    const expected = OPERATION_PREFIXES.get(operation.kind);
    if (!match || !expected || match[1] === expected) continue;
    warnings.push(sourceWarning(file, "operation-id-kind", ["operations", key, "id"],
      `Operation '${operation.id}' is a ${operation.kind} and should use the ${expected} prefix`));
  }
  return warnings;
}

const RULE_CATEGORY_PREFIXES = {
  structural: "SR",
  classification: "CR",
  derivation: "DR",
  equivalence: "EQ",
  validation: "VR",
};
const RULE_ID = /^(?:[a-z][a-z0-9-]*\.)?(SR|CR|DR|EQ|VR)\d{3}$/;

/** @param {string} file @param {Record<string, unknown>} document */
export function ruleCategoryPrefixWarnings(file, document) {
  const warnings = [];
  for (const [category, expected] of Object.entries(RULE_CATEGORY_PREFIXES)) {
    const rules = document[category];
    if (!Array.isArray(rules)) continue;
    for (const [index, rule] of rules.entries()) {
      if (typeof rule?.id !== "string") continue;
      const match = RULE_ID.exec(rule.id);
      if (!match || match[1] === expected) continue;
      warnings.push(sourceWarning(file, "rule-category-prefix", [category, index, "id"],
        `Rule '${rule.id}' is in '${category}', where the expected prefix is ${expected}`));
    }
  }
  return warnings;
}

/** @param {string} file @param {unknown} tracker @param {unknown} trackers */
export function defaultTrackerWarnings(file, tracker, trackers) {
  if (typeof tracker !== "string") return [];
  if (trackers && typeof trackers === "object" && !Array.isArray(trackers) && Object.hasOwn(trackers, tracker)) return [];
  return [sourceWarning(file, "default-tracker-unknown", ["default_tracker"],
    `Default tracker '${tracker}' is absent from the tracker registry`)];
}

/**
 * @param {string} file
 * @param {unknown} layout
 * @param {ReadonlyMap<string, unknown> | undefined} knownBands
 * @param {import("./id-bands.mjs").RetiredBandTable | undefined} retiredBands
 */
export function reservedBandWarnings(file, layout, knownBands, retiredBands) {
  const slices = /** @type {{ slices?: unknown } | undefined} */ (layout)?.slices;
  if (!Array.isArray(slices) || !knownBands?.size) return [];
  const warnings = [];
  slices.forEach((slice, sliceIndex) => {
    if (!Array.isArray(slice?.bands)) return;
    slice.bands.forEach((band, bandIndex) => {
      const prefix = band?.prefix;
      if (typeof prefix !== "string") return;
      const path = ["layout", "slices", sliceIndex, "bands", bandIndex, "prefix"];
      const retired = retiredBands?.bands.find((entry) => entry.old === prefix);
      if (retired) {
        warnings.push(sourceWarning(file, "id-band-retired-prefix", path,
          `The ${prefix} prefix is retired on this schema line. Reserve the ${retired.new} band`));
      } else if (!knownBands.has(prefix)) {
        warnings.push(sourceWarning(file, "id-band-unknown-prefix", path,
          `The ${prefix} prefix has no ID band on this schema line`));
      }
    });
  });
  return warnings;
}

/** @param {string} file @param {unknown} enumerations */
export function enumerationStateWarnings(file, enumerations) {
  if (!Array.isArray(enumerations)) return [];
  const warnings = [];
  const rule = "enumeration-state-integrity";
  enumerations.forEach((enumeration, enumerationIndex) => {
    if (!Array.isArray(enumeration?.values)) return;
    const path = ["enumerations", enumerationIndex, "values"];
    const names = new Map();
    enumeration.values.forEach((value, valueIndex) => {
      const name = typeof value === "string" ? value : value?.name;
      if (typeof name !== "string") return;
      const namePath = typeof value === "string" ? [...path, valueIndex] : [...path, valueIndex, "name"];
      if (!name.trim()) {
        warnings.push(sourceWarning(file, rule, namePath, "An enumeration value needs a nonblank name"));
        return;
      }
      if (names.has(name)) {
        warnings.push(sourceWarning(file, rule, namePath, `Enumeration name '${name}' is declared more than once`));
      }
      names.set(name, (names.get(name) ?? 0) + 1);
    });
    enumeration.values.forEach((value, valueIndex) => {
      if (!Array.isArray(value?.transitions_to)) return;
      value.transitions_to.forEach((target, transitionIndex) => {
        if (typeof target !== "string") return;
        const transitionPath = [...path, valueIndex, "transitions_to", transitionIndex];
        const count = names.get(target) ?? 0;
        if (count === 0) {
          warnings.push(sourceWarning(file, rule, transitionPath, `Transition target '${target}' is absent from this enumeration`));
        } else if (count > 1) {
          warnings.push(sourceWarning(file, rule, transitionPath, `Transition target '${target}' matches multiple enumeration values`));
        }
        if (value.terminal === true) {
          warnings.push(sourceWarning(file, rule, transitionPath, `Terminal value '${value.name}' cannot transition to '${target}'`));
        }
      });
    });
  });
  return warnings;
}

/** @param {string} file @param {unknown} useCases */
export function useCaseBranchWarnings(file, useCases) {
  if (!Array.isArray(useCases)) return [];
  const warnings = [];
  useCases.forEach((useCase, useCaseIndex) => {
    const resolveBranchAnchor = createBranchAnchorLookup(Array.isArray(useCase?.main_scenario) ? useCase.main_scenario : []);
    for (const spelling of ["alternative_flows", "extensions"]) {
      const branches = useCase?.[spelling];
      if (!Array.isArray(branches)) continue;
      branches.forEach((branch, branchIndex) => {
        if (!Number.isInteger(branch?.step)) return;
        const anchor = resolveBranchAnchor(branch.step);
        if (anchor.status === "matched") return;
        warnings.push(sourceWarning(file, "use-case-branch-anchor", ["use_cases", useCaseIndex, spelling, branchIndex, "step"],
          `Branch anchor ${branch.step} matches ${anchor.matchCount} main scenario steps. It must match one step label`));
      });
    }
  });
  return warnings;
}
