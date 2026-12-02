// @ts-check
/**
 * How a migration states what it waits for.
 *
 * A migration lists its predecessors in `dependencies`, each item naming one migration and,
 * optionally, why it waits for it. The older pair, `depends_on` (the ids) and `depends_on_reasons`
 * (a reason per id), is still valid and still read, so a record that uses it gets a warning naming
 * the replacement. A predecessor named in both forms, or twice in `dependencies`, leaves the record
 * saying one thing twice, with possibly two reasons; that is an error. Read for migration documents,
 * inline migrations in `blueprint.yaml`, register entries in the model and tracked register entries
 * (`tracked-register.mjs`).
 */

import { detectSchemaType } from "./schema-types.mjs";

/** @param {unknown} value @returns {value is Record<string, any>} */
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** @param {unknown} value @returns {string[]} */
function strings(value) {
  return Array.isArray(value) ? value.filter((item) => typeof item === "string" && item !== "") : [];
}

/**
 * The findings for one migration record: a document's `migration`, a register entry or a tracked entry.
 *
 * @param {Record<string, unknown>} record
 * @param {string} file the file name the findings show
 * @param {string} label how the findings name the migration
 * @returns {{ errors: string[], warnings: string[] }}
 */
export function migrationDependencyFindings(record, file, label) {
  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const warnings = [];
  const listed = new Set();
  const twice = new Set();
  for (const item of Array.isArray(record.dependencies) ? record.dependencies : []) {
    const migration = isRecord(item) ? item.migration : undefined;
    if (typeof migration !== "string" || migration === "") continue;
    if (listed.has(migration)) {
      twice.add(migration);
      continue;
    }
    listed.add(migration);
  }
  for (const migration of twice) {
    errors.push(`[${file}] ${label} names ${migration} twice in \`dependencies\``);
  }

  const older = [];
  if (record.depends_on !== undefined) older.push("depends_on");
  if (record.depends_on_reasons !== undefined) older.push("depends_on_reasons");
  if (older.length === 0) return { errors, warnings };

  /** @type {Record<string, string[]>} */
  const named = {
    depends_on: strings(record.depends_on),
    depends_on_reasons: (Array.isArray(record.depends_on_reasons) ? record.depends_on_reasons : [])
      .map((entry) => (isRecord(entry) ? entry.migration : undefined))
      .filter((migration) => typeof migration === "string" && migration !== ""),
  };
  for (const field of older) {
    for (const migration of new Set(named[field])) {
      if (!listed.has(migration)) continue;
      errors.push(`[${file}] ${label} names ${migration} in both \`dependencies\` and \`${field}\`: keep it in \`dependencies\` only`);
    }
  }
  const fields = older.map((field) => `\`${field}\``).join(" and ");
  const verb = older.length === 1 ? "is" : "are";
  warnings.push(`[${file}] ${label} lists what it waits for in ${fields}, which ${verb} deprecated: write each predecessor in \`dependencies\` as { migration, reason }`);
  return { errors, warnings };
}

/**
 * The findings for every migration document, inline migration and register entry of the model.
 *
 * @param {Array<{ relFile: string, data: unknown }>} documents
 * @returns {{ errors: string[], warnings: string[] }}
 */
export function modelMigrationDependencyFindings(documents) {
  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const warnings = [];
  for (const { relFile, data } of documents) {
    if (!isRecord(data)) continue;
    const type = detectSchemaType(relFile);
    /** @type {Record<string, unknown>[]} */
    const records = [];
    if (type === "migration" && isRecord(data.migration)) records.push(data.migration);
    if (type === "migrations" && Array.isArray(data.migrations)) records.push(...data.migrations.filter(isRecord));
    // An inline migration in blueprint.yaml is a whole migration document; a file reference holds no header.
    if (type === "blueprint" && Array.isArray(data.migrations)) {
      for (const entry of data.migrations) {
        if (isRecord(entry) && isRecord(entry.migration)) records.push(entry.migration);
      }
    }
    for (const record of records) {
      const label = `Migration ${typeof record.id === "string" ? record.id : "(no id)"}`;
      const found = migrationDependencyFindings(record, relFile, label);
      errors.push(...found.errors);
      warnings.push(...found.warnings);
    }
  }
  return { errors, warnings };
}
