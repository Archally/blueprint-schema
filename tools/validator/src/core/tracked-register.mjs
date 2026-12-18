// @ts-check
/**
 * What a tracked migration register says about the model it sits beside.
 *
 * The register (`.blueprint/migrations.yaml`) lives outside the model directory, so neither the
 * reference walk nor the semantic checks over the built model reach it. Its entries still name
 * things the model declares - a change stream, the accountable team, the teams that execute it,
 * decisions, the goals it supports, the contexts and domains a migration reaches - and those names resolve against the model exactly as a
 * register entry inside the model does: an id nothing declares is a cross-reference error, and a goal
 * resolves only to a Goal (`migration-goals.mjs`).
 *
 * Five further statements are checked here as warnings, the same ones the semantic checks and the
 * validator make for migration documents and register entries:
 *
 *   - an entry names no owner, or names a department or party rather than the team accountable for
 *     it. A name alone is a complete owner statement for a unit the model does not declare yet and
 *     is not reported;
 *   - an entry of `depends_on_reasons` names a migration its `depends_on` does not list, or names a
 *     migration a second time;
 *   - an entry uses the deprecated `depends_on` or `depends_on_reasons` (`migration-dependencies.mjs`,
 *     which also reports a predecessor named twice in `dependencies`, or in both forms, as an error);
 *   - variants of one `variant_group` belong to different change streams, so a map would draw
 *     competing answers to one question in two places. An entry with no stream counts as "no change
 *     stream";
 *   - an entry is `applied` while an inquiry in its `inquiry_refs` is still open, investigating or
 *     deferred (`migration-inquiries.mjs`).
 *
 * Each item of an entry's `dependencies` names another entry of this register. Missing ids
 * remain cross-reference errors. Duplicate ids and dependencies on them are warnings until the
 * compatibility rollout is complete. The older `depends_on` is not resolved here.
 *
 * Only the entry-level fields are read. A `change_set` describes model content that may not exist
 * yet, so its ids are not resolved here; replaying it is what checks them.
 */

import { migrationGovernanceFindings, migrationGovernanceMessage } from "./migration-governance.mjs";
import { collectIds } from "./references.mjs";
import { indexDeclarations, resolveReference } from "./ref-resolve.mjs";
import { unsettledInquiries, unsettledInquiryMessage } from "./migration-inquiries.mjs";
import { isRecord } from "./record.mjs";
import { migrationDependencyFindings } from "./migration-dependencies.mjs";

const OWNER_ARMS = /** @type {const} */ (["team", "department", "party"]);
const CONTEXT_ID = /^([a-z][a-z0-9-]*\.)?BC\d{3,}$/;
const GOAL_FIELD = "motivation_refs.goals";

/** @param {unknown} value @returns {string[]} */
function strings(value) {
  return Array.isArray(value) ? value.filter((item) => typeof item === "string" && item !== "") : [];
}

/**
 * Index every id the model's documents declare.
 *
 * @param {Array<{ relFile: string, data: unknown }>} documents the model's parsed documents
 */
export function indexModelDeclarations(documents) {
  const declarations = [];
  for (const { relFile, data } of documents) {
    if (!data || typeof data !== "object") continue;
    const declared = new Map();
    collectIds(data, declared, new Map(), [relFile]);
    for (const [id, loc] of declared) declarations.push({ id, handle: loc });
  }
  return indexDeclarations(declarations);
}

/**
 * The references each entry makes to the model, with the field each sits at.
 *
 * @param {Record<string, unknown>} entry
 * @returns {Array<{ value: string, field: string, definition?: string }>}
 */
function entryReferences(entry) {
  const refs = [];
  const stream = entry.change_stream_ref;
  if (typeof stream === "string" && stream !== "") refs.push({ value: stream, field: "change_stream_ref" });
  const owner = (isRecord(entry.owned_by) ? entry.owned_by : null);
  for (const arm of OWNER_ARMS) {
    const value = owner?.[arm];
    if (typeof value === "string" && value !== "") refs.push({ value, field: `owned_by.${arm}` });
  }
  (Array.isArray(entry.executed_by) ? entry.executed_by : []).forEach((item, index) => {
    const team = (isRecord(item) ? item.team : undefined);
    if (typeof team !== "string") {
      return;
    }
    if (team === "") {
      return;
    }
    refs.push({ value: team, field: `executed_by[${index}].team` });
  });
  for (const [collection, definition] of [["related_decisions", "decision_ref"], ["leverage_refs", "leverage_ref"]]) {
    const values = entry[collection];
    if (!Array.isArray(values)) continue;
    values.forEach((value, index) => {
      if (typeof value !== "string" || value === "") return;
      refs.push({ value, field: `${collection}[${index}]`, definition });
    });
  }
  strings(entry.inquiry_refs).forEach((value, index) => refs.push({ value, field: `inquiry_refs[${index}]` }));
  const motivation = (isRecord(entry.motivation_refs) ? entry.motivation_refs : null);
  strings(motivation?.goals).forEach((value, index) => refs.push({ value, field: `${GOAL_FIELD}[${index}]` }));
  const reach = (isRecord(entry.reach) ? entry.reach : null);
  strings(reach?.bounded_context_refs).forEach((value, index) => {
    // The kebab-name form of a context reference is a name, not an id, as everywhere else.
    if (CONTEXT_ID.test(value)) refs.push({ value, field: `reach.bounded_context_refs[${index}]` });
  });
  strings(reach?.domain_refs).forEach((value, index) => refs.push({ value, field: `reach.domain_refs[${index}]` }));
  return refs;
}

/** @param {Record<string, unknown>} entry @param {number} index */
function labelOf(entry, index) {
  return typeof entry.id === "string" && entry.id !== "" ? entry.id : `entry ${index}`;
}

/**
 * Check a tracked register's entries against the model.
 *
 * @param {unknown} register the parsed register (a sequence of entries)
 * @param {ReturnType<typeof indexDeclarations>} index the model's declarations
 * @param {string} rel the register's name as findings show it
 * @param {Map<string, string>} [statuses] the status of each inquiry the model declares
 * @param {Set<string>} [goals] the goals the model declares (`declaredGoals`); a goal reference
 *   resolves only to one of them, so an entry checked without them names no goal
 * @param {ReturnType<typeof import("./reference-catalogs.mjs").indexReferenceCatalogs>} [resolveCatalog]
 * @returns {{ crossErrors: string[], warnings: string[] }}
 */
export function trackedRegisterFindings(register, index, rel, statuses = new Map(), goals = new Set(), resolveCatalog) {
  const crossErrors = [];
  const warnings = [];
  if (!Array.isArray(register)) return { crossErrors, warnings };

  /** @type {Map<string, Array<{ id: string, stream: string | null }>>} */
  const groups = new Map();
  /** @type {Map<string, number[]>} */
  const positionsById = new Map();
  register.forEach((item, position) => {
    const id = (isRecord(item) ? item.id : undefined);
    if (typeof id !== "string" || id === "") return;
    const positions = positionsById.get(id) ?? [];
    positions.push(position);
    positionsById.set(id, positions);
  });
  const locationsOf = (positions) => positions.map((position) => `${rel}#/${position}/id`).join(", ");
  for (const [id, positions] of positionsById) {
    if (positions.length < 2) continue;
    warnings.push(`[duplicate-tracked-migration-id] '${id}' has multiple declarations: ${locationsOf(positions)}`);
  }

  register.forEach((item, position) => {
    if (!isRecord(item)) return;
    const entry = item;
    const id = labelOf(entry, position);
    const at = `${rel} [${position}]`;

    for (const { value, field, definition } of entryReferences(entry)) {
      if (field.startsWith(GOAL_FIELD)) {
        if (goals.has(value)) continue;
      } else {
        const resolved = resolveReference(index, value).status !== "unresolved";
        const typed = definition ? resolveCatalog?.([definition], value, true) : undefined;
        if (typed === "ambiguous" || (resolved && typed === "unresolved")) {
          warnings.push(`[typed-reference-${typed}] '${value}' at ${at}.${field} (tracked migration ${id}) needs one declaration in its typed catalog`);
          continue;
        }
        if (resolved) continue;
      }
      crossErrors.push(`Missing reference '${value}' at ${at}.${field} (tracked migration ${id})`);
    }

    if (entry.status === "applied") {
      const message = unsettledInquiryMessage(rel, `Tracked migration ${id}`, "applied", unsettledInquiries(entry, statuses));
      if (message) warnings.push(message);
    }

    const owner = (isRecord(entry.owned_by) ? entry.owned_by : null);
    if (!owner) {
      warnings.push(`[${rel}] Tracked migration ${id} names no accountable team: state it in \`owned_by.team\``);
    } else if (typeof owner.team !== "string" || owner.team === "") {
      const arm = ["department", "party"].find((name) => typeof owner[name] === "string" && owner[name] !== "");
      if (arm) {
        warnings.push(`[${rel}] Tracked migration ${id} names a ${arm} (${owner[arm]}) as its accountable owner: name the one team accountable for it in \`owned_by.team\``);
      }
    }

    (Array.isArray(entry.dependencies) ? entry.dependencies : []).forEach((item, slot) => {
      const migration = (isRecord(item) ? item.migration : undefined);
      if (typeof migration !== "string" || migration === "") return;
      const positions = positionsById.get(migration);
      if (!positions) {
        crossErrors.push(`Missing reference '${migration}' at ${at}.dependencies[${slot}].migration (tracked migration ${id})`);
      } else if (positions.length > 1) {
        warnings.push(`[tracked-migration-dependency-ambiguous] '${migration}' at ${at}.dependencies[${slot}].migration (tracked migration ${id}) has multiple declarations: ${locationsOf(positions)}`);
      }
    });

    const dependencies = migrationDependencyFindings(entry, rel, `Tracked migration ${id}`);
    crossErrors.push(...dependencies.errors);
    warnings.push(...dependencies.warnings);

    const waits = new Set(strings(entry.depends_on));
    const named = new Set();
    for (const reason of Array.isArray(entry.depends_on_reasons) ? entry.depends_on_reasons : []) {
      const migration = (isRecord(reason) ? reason.migration : undefined);
      if (typeof migration !== "string" || migration === "") continue;
      if (named.has(migration)) {
        warnings.push(`[${rel}] Tracked migration ${id} states a reason for waiting for ${migration} twice in \`depends_on_reasons\``);
        continue;
      }
      named.add(migration);
      if (!waits.has(migration)) {
        warnings.push(`[${rel}] Tracked migration ${id} states a reason for waiting for ${migration}, which its \`depends_on\` does not list`);
      }
    }

    const group = entry.variant_group;
    if (typeof group === "string" && group !== "") {
      const stream = typeof entry.change_stream_ref === "string" && entry.change_stream_ref !== "" ? entry.change_stream_ref : null;
      const members = groups.get(group) ?? [];
      members.push({ id, stream });
      groups.set(group, members);
    }
  });

  for (const [group, members] of groups) {
    const streams = new Set(members.map((member) => member.stream));
    if (streams.size < 2) continue;
    const listed = members.map((member) => `${member.id} (${member.stream ?? "no change stream"})`).join(", ");
    warnings.push(`[${rel}] Variants of group '${group}' belong to different change streams: ${listed}. Variants answer one question, so they belong to one stream`);
  }

  warnings.push(...migrationGovernanceFindings([], { file: rel, entries: register }).map(migrationGovernanceMessage));
  return { crossErrors, warnings };
}
