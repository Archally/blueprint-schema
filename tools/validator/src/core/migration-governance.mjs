// @ts-check

import { orderMigrations } from "./migration-order.mjs";
import { detectSchemaType } from "./schema-types.mjs";

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const rows = (/** @type {unknown} */ value) => Array.isArray(value) ? value : [];

/** Read each named prerequisite once and retain the authored field path. */
export function migrationWaits(/** @type {Record<string, unknown>} */ record) {
  /** @type {Map<string, string>} */
  const waits = new Map();
  rows(record.dependencies).forEach((item, index) => {
    if (!isRecord(item) || typeof item.migration !== "string" || !item.migration) return;
    if (waits.has(item.migration)) return;
    waits.set(item.migration, `/dependencies/${index}/migration`);
  });
  rows(record.depends_on).forEach((id, index) => {
    if (typeof id !== "string" || !id) return;
    if (waits.has(id)) return;
    waits.set(id, `/depends_on/${index}`);
  });
  return waits;
}

/**
 * @typedef {{ file: string, field: string, position: number | null, kind: "program" | "register" | "tracked", record: Record<string, unknown>, id: string }} Source
 * @typedef {{ relFile: string, data: unknown }} Document
 * @typedef {{ file: string, entries: readonly unknown[] }} TrackedRegister
 * @typedef {{ ruleId: string, severity: "warn", file: string, field: string, id: string, message: string }} MigrationFinding
 */

/**
 * @param {readonly Document[]} documents
 * @param {TrackedRegister} [tracked]
 * @returns {Source[]}
 */
function migrationSources(documents, tracked) {
  /** @type {Source[]} */
  const sources = [];
  /** @param {Omit<Source, "record" | "id">} location @param {unknown} value */
  const add = (location, value) => {
    if (!isRecord(value) || typeof value.id !== "string" || !value.id) return;
    sources.push({ ...location, record: value, id: value.id });
  };
  for (const { relFile: file, data } of documents) {
    if (!isRecord(data)) continue;
    const type = detectSchemaType(file);
    if (type === "migration") {
      add({ file, field: "/migration", position: null, kind: "program" }, data.migration);
    } else if (type === "migrations") {
      rows(data.migrations).forEach((record, position) =>
        add({ file, field: `/migrations/${position}`, position, kind: "register" }, record));
    } else if (type === "blueprint") {
      rows(data.migrations).forEach((entry, position) => {
        if (!isRecord(entry)) return;
        add({ file, field: `/migrations/${position}/migration`, position: null, kind: "program" }, entry.migration);
      });
    }
  }
  tracked?.entries.forEach((record, position) =>
    add({ file: tracked.file, field: `/${position}`, position, kind: "tracked" }, record));
  return sources;
}

/** @param {Source} source */
const carriedOut = ({ kind, record }) => record.status === (kind === "register" ? "completed" : "applied");

/** @param {unknown} sites @returns {{ suffix: string, message: string }[]} */
function editWindowFindings(sites) {
  const findings = [];
  for (const [siteIndex, site] of rows(sites).entries()) {
    if (!isRecord(site)) continue;
    let previousEnd = 0;
    for (const [windowIndex, window] of rows(site.windows).entries()) {
      if (!isRecord(window)) continue;
      const { start, end } = window;
      if (typeof start !== 'number' || typeof end !== 'number') continue;
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < 0) continue;
      const field = `/edit_sites/${siteIndex}/windows/${windowIndex}`;
      if (start > end) {
        findings.push({ suffix: `${field}/end`, message: `start ${start} exceeds end ${end}` });
        continue;
      }
      if (start < previousEnd) {
        findings.push({ suffix: `${field}/start`, message: `start ${start} precedes an earlier window's end ${previousEnd}` });
      }
      previousEnd = Math.max(previousEnd, end);
    }
  }
  return findings;
}

/**
 * Evaluate authored register and migration facts without folding the tracked register into the
 * built graph. Both callers supply the same resolved sources and retain the authored field paths.
 *
 * @param {readonly Document[]} documents
 * @param {TrackedRegister} [tracked]
 * @returns {MigrationFinding[]}
 */
export function migrationGovernanceFindings(documents, tracked) {
  const sources = migrationSources(documents, tracked);
  const modelById = new Map();
  const trackedById = new Map();
  const positions = new Map();
  const appliedAlternatives = new Map();
  /** @type {MigrationFinding[]} */
  const findings = [];
  /** @param {Source} source @param {string} ruleId @param {string} suffix @param {string} message */
  const report = (source, ruleId, suffix, message) => {
    const field = source.field + suffix;
    findings.push({ ruleId, severity: "warn", file: source.file, field, id: source.id, message });
  };

  sources.forEach((source, position) => {
    const index = source.kind === "tracked" ? trackedById : modelById;
    const matches = index.get(source.id) ?? [];
    matches.push(source);
    index.set(source.id, matches);
    positions.set(source, String(position));
  });
  for (const source of sources) {
    const { variant_group: group } = source.record;
    if (source.kind !== "tracked" || !carriedOut(source) || typeof group !== "string" || !group) continue;
    if (trackedById.get(source.id)?.length !== 1) continue;
    const previous = appliedAlternatives.get(group);
    if (previous) {
      report(source, "migration-applied-alternatives", "/variant_group",
        `Tracked migrations ${previous.id} and ${source.id} are both applied in variant group '${group}'.`);
    } else {
      appliedAlternatives.set(group, source);
    }
  }

  for (const source of sources) {
    if (source.kind !== 'tracked') continue;
    for (const { suffix, message } of editWindowFindings(source.record.edit_sites)) {
      report(source, 'migration-edit-window-order', suffix, `Migration ${source.id} edit window: ${message}.`);
    }
  }

  const edges = sources.map((source, position) => {
    const index = source.kind === "tracked" ? trackedById : modelById;
    const dependsOn = [];
    /** @type {Map<string, string>} */
    const fields = new Map();
    for (const [id, field] of migrationWaits(source.record)) {
      /** @type {Source[]} */
      const matches = index.get(id) ?? [];
      const local = matches.filter((match) => match.file === source.file && match.kind === source.kind);
      const candidates = local.length > 0 ? local : matches;
      if (candidates.length !== 1) continue; // Missing and ambiguous refs have their own diagnostics.
      const [predecessor] = candidates;
      const key = positions.get(predecessor);
      dependsOn.push(key);
      fields.set(key, field);
      if (!carriedOut(source) || predecessor === source) continue;
      if (typeof predecessor.record.status !== "string") continue;
      if (!carriedOut(predecessor)) {
        report(source, "migration-predecessor-state", field,
          `Migration ${source.id} is ${source.record.status} but prerequisite ${id} is ${predecessor.record.status}.`);
      } else if (source.kind === "register" && predecessor.kind === "register" && source.file === predecessor.file &&
          source.position !== null && predecessor.position !== null && source.position < predecessor.position) {
        report(source, "migration-predecessor-order", field,
          `Migration ${source.id} is listed before its prerequisite ${id}; list the prerequisite first.`);
      }
    }
    return { id: String(position), dependsOn, fields };
  });

  for (const cycle of orderMigrations(edges).cycles) {
    const [first, next] = cycle;
    const source = sources[Number(first)];
    const witness = cycle.map((key) => sources[Number(key)].id).join(" -> ");
    report(source, "migration-dependency-cycle", edges[Number(first)].fields.get(next) ?? "",
      `Migration dependency cycle: ${witness}.`);
  }
  return findings;
}

export function migrationGovernanceMessage(/** @type {MigrationFinding} */ finding) {
  return `[${finding.ruleId}] [${finding.file}#${finding.field}] ${finding.message}`;
}
