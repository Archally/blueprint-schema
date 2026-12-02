// @ts-check
/**
 * A migration carried out while an inquiry it waits on is still unsettled.
 *
 * A migration names the inquiries whose answer it waits on in `inquiry_refs`. Waiting is the normal
 * state of a draft. A migration that has been carried out (a document or a tracked entry `applied`,
 * a register entry `completed`) while one of those inquiries is still `open`, `investigating` or
 * `deferred` went ahead without the answer it said it needed; that is reported as a warning, since a
 * model may record what happened. The inquiry's status is read from the model file that declares it.
 * An inquiry no model file declares has the status the applied migration documents give it, read in
 * the order of their ids and, within one, entity changes before property changes, as a replay applies
 * them; one only a migration not yet applied adds has no status yet and is not read.
 */

import { detectSchemaType } from "./schema-types.mjs";

/** The inquiry statuses that leave the question unsettled. */
const UNSETTLED = new Set(["open", "investigating", "deferred"]);

/**
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * @param {unknown} value
 * @returns {string[]}
 */
function strings(value) {
  return Array.isArray(value) ? value.filter((item) => typeof item === "string" && item !== "") : [];
}

/**
 * The status applied migration documents give inquiries, by id, in the order a replay applies them.
 *
 * @param {Array<{ relFile: string, data: unknown }>} documents
 * @returns {Map<string, string>}
 */
function appliedInquiryStatuses(documents) {
  const statuses = new Map();
  const applied = [];
  for (const { relFile, data } of documents) {
    if (detectSchemaType(relFile) !== "migration") continue;
    const migration = isRecord(data) ? data.migration : undefined;
    if (!isRecord(migration)) continue;
    if (migration.status !== "applied") continue;
    applied.push({ id: typeof migration.id === "string" ? migration.id : "", changes: /** @type {Record<string, any>} */ (data).changes ?? {} });
  }
  applied.sort((left, right) => left.id.localeCompare(right.id, "en", { numeric: true }));
  const record = (/** @type {unknown} */ body, /** @type {unknown} */ fallback) => {
    if (!isRecord(body)) return;
    const inquiry = typeof body.id === "string" ? body.id : fallback;
    if (typeof inquiry !== "string") return;
    if (typeof body.status !== "string") return;
    statuses.set(inquiry, body.status);
  };
  for (const { changes } of applied) {
    for (const change of Array.isArray(changes.entities) ? changes.entities : []) {
      if (!isRecord(change)) continue;
      if (change.entity_type !== "inquiry") continue;
      if (change.kind === "remove") {
        statuses.delete(change.target);
        continue;
      }
      if (change.kind === "split") {
        for (const part of Array.isArray(change.after) ? change.after : []) record(part, undefined);
        continue;
      }
      record(change.after, change.target);
    }
    for (const change of Array.isArray(changes.properties) ? changes.properties : []) {
      if (!isRecord(change)) continue;
      if (change.kind !== "set") continue;
      if (change.property !== "status") continue;
      if (typeof change.target !== "string") continue;
      if (typeof change.value !== "string") continue;
      // A status set on a target this walk has not met as an inquiry is read only when the change says it is one.
      const knownInquiry = change.entity_type === "inquiry" || statuses.has(change.target);
      if (!knownInquiry) continue;
      statuses.set(change.target, change.value);
    }
  }
  return statuses;
}

/**
 * The status of every inquiry, by id: from the model file that declares it, else from the applied
 * migration documents (see the module comment).
 *
 * @param {Array<{ relFile: string, data: unknown }>} documents
 * @returns {Map<string, string>}
 */
export function inquiryStatuses(documents) {
  const statuses = appliedInquiryStatuses(documents);
  for (const { relFile, data } of documents) {
    if (detectSchemaType(relFile) !== "motivation" || !data || typeof data !== "object") continue;
    const inquiries = /** @type {Record<string, unknown>} */ (data).inquiries;
    if (!Array.isArray(inquiries)) continue;
    for (const inquiry of inquiries) {
      if (!inquiry || typeof inquiry !== "object") continue;
      const { id, status } = /** @type {Record<string, unknown>} */ (inquiry);
      if (typeof id === "string" && typeof status === "string") statuses.set(id, status);
    }
  }
  return statuses;
}

/**
 * The unsettled inquiries a carried-out migration waits on, each with its status.
 *
 * @param {Record<string, unknown>} migration a migration document's `migration`, or a register entry
 * @param {Map<string, string>} statuses
 * @returns {Array<{ inquiry: string, status: string }>}
 */
export function unsettledInquiries(migration, statuses) {
  const unsettled = [];
  for (const inquiry of new Set(strings(migration.inquiry_refs))) {
    const status = statuses.get(inquiry);
    if (status && UNSETTLED.has(status)) unsettled.push({ inquiry, status });
  }
  return unsettled;
}

/**
 * The warning for one carried-out migration, or null.
 *
 * @param {string} file
 * @param {string} label how the finding names the migration
 * @param {string} state the status that says it was carried out
 * @param {Array<{ inquiry: string, status: string }>} unsettled
 */
export function unsettledInquiryMessage(file, label, state, unsettled) {
  if (unsettled.length === 0) return null;
  const listed = unsettled.map(({ inquiry, status }) => `${inquiry} (${status})`).join(", ");
  return `[${file}] ${label} is ${state} while ${unsettled.length === 1 ? "an inquiry" : "inquiries"} it waits on ${unsettled.length === 1 ? "is" : "are"} unsettled: ${listed}. Settle the inquiry, or remove it from \`inquiry_refs\` if the migration no longer waits on it`;
}

/**
 * Every migration document `applied`, and register entry `completed`, while waiting on an unsettled
 * inquiry. The tracked register is read by `tracked-register.mjs` with the same functions.
 *
 * @param {Array<{ relFile: string, data: unknown }>} documents
 * @returns {{ warnings: Array<{ file: string, message: string }> }}
 */
export function migrationInquiryFindings(documents) {
  const warnings = [];
  const statuses = inquiryStatuses(documents);
  if (statuses.size === 0) return { warnings };
  for (const { relFile, data } of documents) {
    if (!data || typeof data !== "object") continue;
    const type = detectSchemaType(relFile);
    /** @type {Array<{ record: Record<string, unknown>, state: string }>} */
    const carriedOut = [];
    if (type === "migration") {
      const migration = /** @type {Record<string, any>} */ (data).migration;
      if (migration && typeof migration === "object" && migration.status === "applied") carriedOut.push({ record: migration, state: "applied" });
    } else if (type === "migrations") {
      const entries = /** @type {Record<string, unknown>} */ (data).migrations;
      for (const entry of Array.isArray(entries) ? entries : []) {
        if (entry && typeof entry === "object" && entry.status === "completed") carriedOut.push({ record: entry, state: "completed" });
      }
    }
    for (const { record, state } of carriedOut) {
      const label = `Migration ${typeof record.id === "string" ? record.id : "(no id)"}`;
      const message = unsettledInquiryMessage(relFile, label, state, unsettledInquiries(record, statuses));
      if (message) warnings.push({ file: relFile, message });
    }
  }
  return { warnings };
}
