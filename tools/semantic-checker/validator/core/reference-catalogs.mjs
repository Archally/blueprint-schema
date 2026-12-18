// @ts-check
import { MIGRATION_KIND_ALIASES } from "./migration-kinds.mjs";
import { isRecord } from "./record.mjs";
import { detectSchemaType } from "./schema-types.mjs";
import { isDomainKeyRef } from "./operation-keys.mjs";
import { indexKeyedDeclarations } from "./declaration-integrity.mjs";
import { migrationDeclarations } from "./decision-migration-declarations.mjs";

/** @typedef {{ layers: string[], kind: string, paths: string[][], keyed?: boolean, idKey?: string, descendants?: string }} Catalog */

/** @type {Catalog} */
const operations = { layers: ["domain"], kind: "operation", paths: [["operations"]], keyed: true };
/** @type {Catalog} */
const processes = { layers: ["story"], kind: "process", paths: [["processes"], ["stories"]] };
const uiLayers = ["interactions", "ui"];

// The catalogs used by the advisory reference walk. Each path names collections, in nesting
// order, so an id in a record's metadata cannot masquerade as a declaration.
/** @type {Record<string, Catalog>} */
const catalogsByDefinition = {
  bounded_context_ref: { layers: ["arch"], kind: "context", paths: [["contexts"], ["parties", "contexts"]] },
  assumption_ref: { layers: ["motivation"], kind: "assumption", paths: [["assumptions"]] },
  actor_ref: { layers: ["concepts"], kind: "actor", paths: [["actors"]] },
  concept_ref: { layers: ["concepts"], kind: "concept", paths: [["concepts"]] },
  enumeration_ref: { layers: ["concepts"], kind: "enumeration", paths: [["enumerations"]] },
  operation_ref: operations,
  command_ref: operations,
  event_ref: operations,
  query_ref: operations,
  document_ref: operations,
  error_ref: { layers: ["domain"], kind: "error", paths: [["errors"]], keyed: true },
  rule_ref: {
    layers: ["rules"], kind: "rule",
    paths: ["structural", "classification", "derivation", "equivalence", "validation"].map((section) => [section]),
  },
  transition_ref: { layers: ["rules"], kind: "transition", paths: [["transition"]] },
  process_ref: processes,
  story_ref: processes,
  question_ref: { layers: ["domain"], kind: "question", paths: [["questions"]] },
  screen_ref: { layers: uiLayers, kind: "screen", paths: [["screens"]] },
  ui_action_ref: { layers: uiLayers, kind: "ui-action", paths: [["actions"]] },
  ui_nav_ref: { layers: uiLayers, kind: "ui-navigation", paths: [["navigation"]] },
  visual_component_ref: { layers: uiLayers, kind: "visual-component", paths: [["visual_components"]] },
  infra_resource_ref: { layers: ["infrastructure", "rg"], kind: "resource", paths: [["resources"]] },
  model_ref: {
    layers: ["models"], kind: "model", idKey: "x-model-id", keyed: true,
    paths: ["schemas", "x-field", "x-parameter", "headers", "messageTraits"].map((section) => ["components", section]),
  },
  goal_ref: { layers: ["motivation"], kind: "goal", paths: [["goals"]] },
  risk_ref: { layers: ["motivation"], kind: "risk", paths: [["risks"]] },
  metric_ref: { layers: ["quality"], kind: "metric", paths: [["metrics"]] },
  decision_ref: { layers: ["decisions"], kind: "decision", paths: [["decisions"]] },
  milestone_ref: { layers: ["roadmap"], kind: "milestone", paths: [["milestones"]] },
  work_item_ref: { layers: ["roadmap"], kind: "work-item", paths: [["work_items"]], descendants: "children" },
  leverage_ref: { layers: ["leverage"], kind: "leverage-point", paths: [["leverage_points"]] },
  finding_ref: { layers: ["quality"], kind: "finding", paths: [["findings"]] },
  migration_ref: { layers: ["migration", "migrations"], kind: "migration", paths: [] },
  value_stream_ref: { layers: ["value-stream"], kind: "value-stream", paths: [["value_streams"]] },
  user_story_ref: { layers: ["story"], kind: "user-story", paths: [["user_stories"]] },
  use_case_ref: { layers: ["story"], kind: "use-case", paths: [["use_cases"]] },
  party_ref: { layers: ["arch", "org", "organization"], kind: "party", paths: [["parties"]] },
  department_ref: { layers: ["org", "organization"], kind: "department", paths: [["parties", "departments"]] },
  team_ref: { layers: ["org", "organization"], kind: "team", paths: [["parties", "teams"], ["parties", "departments", "teams"]] },
};

/** @type {Catalog[]} */
const changeTargetCatalogs = [
  ...Object.entries({
    concepts: { association: "associations", persona: "personas" },
    blueprint: { product: "products", domain: "domains" },
    arch: { probe: "probes", "message-channel": "channels", package: "packages" },
    decisions: { "business-decision": "business_decisions" },
    motivation: { "non-goal": "non_goals", "trade-off": "trade_offs", inquiry: "inquiries", concern: "concerns" },
    quality: { kpi: "kpis", slo: "slos", sla: "slas", security: "security", compliance: "compliance", resilience: "resilience" },
    dynamics: { parallelism: "parallelism", ordering: "ordering", "race-condition": "race_conditions" },
    "test-cases": { "fitness-function": "fitness_functions" },
    leverage: { "watch-item": "watchlist" },
    infrastructure: { environment: "environments", binding: "bindings", "deployment-scope": "deployment_scopes" },
  }).flatMap(([layer, collections]) => Object.entries(collections)
    .map(([kind, collection]) => ({ layers: [layer], kind, paths: [[collection]] }))),
  { layers: ["capability"], kind: "capability", paths: [["capabilities"]], descendants: "children" },
  { layers: ["test-cases"], kind: "test-case", paths: [["happy_path"], ["edge_cases"], ["error_cases"]] },
  ...Object.entries({ "telemetry-flow": "flows", "log-convention": "log_conventions", "telemetry-viewpoint": "viewpoints" })
    .map(([kind, collection]) => ({ layers: ["infrastructure"], kind, paths: [["telemetry", collection]] })),
  { layers: ["story"], kind: "process-activity", paths: [["processes", "activities"], ["stories", "activities"]] },
  ...["service", "dependency"].map((kind) => {
    const path = ["contexts", kind === "dependency" ? "dependencies" : "services"];
    return { layers: ["arch"], kind, paths: [path, ["parties", ...path]] };
  }),
];

const catalogs = [...new Set([...Object.values(catalogsByDefinition), ...changeTargetCatalogs])];
const catalogByKind = new Map(catalogs.map((catalog) => [catalog.kind, catalog]));
for (const [kind, canonical] of Object.entries(MIGRATION_KIND_ALIASES)) {
  const catalog = catalogByKind.get(canonical);
  if (catalog) catalogByKind.set(kind, catalog);
}

/** @param {unknown} data @param {string[]} path @param {boolean} keyed @returns {unknown[]} */
function entriesAt(data, [collection, ...rest], keyed) {
  if (!isRecord(data) || !Object.hasOwn(data, collection)) return [];
  const entries = data[collection];
  if (rest.length > 0 && isRecord(entries)) return entriesAt(entries, rest, keyed);
  if (rest.length === 0 && keyed && isRecord(entries)) return Object.values(entries);
  if (!Array.isArray(entries)) return [];
  return rest.length === 0 ? entries : entries.flatMap((entry) => entriesAt(entry, rest, keyed));
}

/** @typedef {{ relFile: string, entry: Record<string, unknown> }} AuthoredDeclaration */

/**
 * @param {import("./cross-references.mjs").ModelDocument[]} documents
 * @param {{ legacyOperationLists?: boolean }} [options] compatibility for older schema-less report inputs
 */
export function indexReferenceCatalogs(documents, options) {
  /** @type {Map<Catalog, Map<string, AuthoredDeclaration[]>>} */
  const loaded = new Map();
  /** @type {Set<Catalog>} */
  const availableCatalogs = new Set();
  /** @type {Map<string, Record<string, unknown>>} */
  const domainDocuments = new Map();

  /** @param {Catalog} catalog @param {string} relFile @param {unknown} entry @param {boolean} authored */
  function addDeclaration(catalog, relFile, entry, authored) {
    if (!isRecord(entry)) return;
    const id = entry[catalog.idKey ?? "id"];
    if (authored && catalog.descendants) {
      for (const child of entriesAt(entry, [catalog.descendants], false)) {
        addDeclaration(catalog, relFile, child, true);
      }
    }
    if (typeof id !== "string") return;
    const ids = loaded.get(catalog) ?? new Map();
    loaded.set(catalog, ids);
    const declarations = ids.get(id) ?? [];
    if (authored) declarations.push({ relFile, entry });
    ids.set(id, declarations);
  }

  for (const { relFile, data } of documents) {
    if (!isRecord(data)) continue;
    const layer = detectSchemaType(relFile);
    if (layer === "domain") {
      domainDocuments.set(relFile, data);
      if (options?.legacyOperationLists && !Object.hasOwn(data, "operations")) {
        for (const field of ["commands", "events", "queries", "documents"]) {
          for (const entry of entriesAt(data, [field], false)) {
            addDeclaration(operations, relFile, entry, true);
          }
        }
      }
    }
    for (const catalog of catalogs) {
      if (!layer || !catalog.layers.includes(layer)) continue;
      availableCatalogs.add(catalog);
      if (catalog.kind === "migration") {
        for (const { item } of migrationDeclarations(data)) addDeclaration(catalog, relFile, item, true);
      }
      for (const path of catalog.paths) {
        for (const entry of entriesAt(data, path, catalog.keyed ?? false)) {
          addDeclaration(catalog, relFile, entry, true);
        }
      }
    }
    if (layer !== "migration" || !Array.isArray(data.changes?.entities)) continue;
    for (const change of data.changes.entities) {
      if (!isRecord(change) || typeof change.entity_type !== "string") continue;
      const catalog = catalogByKind.get(change.entity_type);
      if (!catalog) continue;
      addDeclaration(catalog, relFile, change.before, false);
      const after = Array.isArray(change.after) ? change.after : [change.after];
      for (const entry of after) addDeclaration(catalog, relFile, entry, false);
    }
  }

  /** @type {ReturnType<typeof indexKeyedDeclarations> | undefined} */
  let keyed;
  /** @param {"operations" | "errors"} collection @param {string} value */
  function aliasDeclarations(collection, value) {
    keyed ??= indexKeyedDeclarations(documents);
    const claims = collection === "operations" ? keyed.operations.effective.get(value) : keyed.errors.get(value);
    return claims?.flatMap(({ source: { relFile, path } }) => {
      const entries = domainDocuments.get(relFile)?.[collection];
      const entry = isRecord(entries) ? entries[path[1]] : undefined;
      return isRecord(entry) ? [{ relFile, entry }] : [];
    });
  }

  /**
   * Source validity and the authored occurrences eligible to supply a label. Historical bodies
   * can prove that a typed target exists without supplying a current label.
   * @param {Iterable<string>} definitions @param {string} value @param {boolean} [unique]
   * @param {AuthoredDeclaration} [decisionRationale] container for decision-local option IDs
   * @returns {{ status: "resolved" | "ambiguous" | "unresolved" | "unavailable", declarations: AuthoredDeclaration[] }}
   */
  function lookup(definitions, value, unique = true, decisionRationale) {
    let available = true;
    let matched = false;
    const declarations = [];
    /** @type {Set<Catalog | undefined>} */
    const visited = new Set();
    for (const definition of definitions) {
      if (definition === "decision_option_id" && decisionRationale) {
        const { relFile, entry: rationale } = decisionRationale;
        const options = entriesAt(rationale, ["options"], false);
        for (const option of options) {
          if (!isRecord(option) || option.id !== value) continue;
          matched = true;
          declarations.push({ relFile, entry: option });
        }
        continue;
      }
      const catalog = Object.hasOwn(catalogsByDefinition, definition) ? catalogsByDefinition[definition] : undefined;
      if (visited.has(catalog)) continue;
      visited.add(catalog);
      if (!catalog) {
        available = false;
        continue;
      }
      const collection = catalog === operations ? "operations" : catalog.kind === "error" ? "errors" : undefined;
      const matches = collection && isDomainKeyRef(value)
        ? aliasDeclarations(collection, value) : loaded.get(catalog)?.get(value);
      if (matches) {
        matched = true;
        // A party is allowed to be restated in the architecture and organization layers.
        declarations.push(...(catalog.kind === "party" ? matches.slice(0, 1) : matches));
      }
      if (!availableCatalogs.has(catalog)) available = false;
    }
    if (unique && declarations.length > 1) return { status: "ambiguous", declarations };
    if (matched) return { status: "resolved", declarations };
    return { status: available ? "unresolved" : "unavailable", declarations };
  }

  return Object.assign(
    /** @param {Iterable<string>} definitions @param {string} value @param {boolean} [unique] */
    (definitions, value, unique = false) => lookup(definitions, value, unique).status,
    {
      lookup,
      /** @param {string} kind @param {string} value */
      resolveKind(kind, value) {
        const catalog = catalogByKind.get(kind);
        const declarations = catalog ? loaded.get(catalog)?.get(value) : undefined;
        if ((declarations?.length ?? 0) > 1 && kind !== "party") return "ambiguous";
        if (declarations) return "resolved";
        if (!catalog || !availableCatalogs.has(catalog)) return "unavailable";
        for (const [other, ids] of loaded) {
          if (other !== catalog && ids.has(value)) return "wrong-kind";
        }
        return "unresolved";
      },
    },
  );
}
