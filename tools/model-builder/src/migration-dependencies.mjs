// @ts-check
/**
 * The migrations a migration waits for, read from either way a record can state them.
 *
 * A migration document, a register entry and a tracked register entry list their predecessors in
 * `dependencies`: one item per predecessor, naming it (`migration`) and, optionally, why the
 * migration waits for it (`reason`). The older pair - `depends_on`, the ids, and
 * `depends_on_reasons`, a reason per id - is still read, so a record written either way, or both,
 * yields one list. Every reader that orders, replays or draws migrations reads this list, so the two
 * forms can never order or draw differently.
 *
 * Plain JavaScript that imports nothing, so the model builder and a command-line package that
 * depends on no domain package read predecessors through the same code. The cases every reader must
 * agree on are `migration-dependencies.cases.json`.
 */

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * A migration id as written: a string, or a number YAML read from an unquoted id.
 *
 * @param {unknown} value
 * @returns {string | null}
 */
function idOf(value) {
  if (typeof value === 'string') {
    return value === '' ? null : value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

/** @param {unknown} value @returns {string | undefined} */
function reasonOf(value) {
  if (typeof value !== 'string') return undefined;
  if (value.trim() === '') return undefined;
  return value;
}

/** @param {unknown} value @returns {unknown[]} */
function listOf(value) {
  return Array.isArray(value) ? value : [];
}

/**
 * Every naming of a predecessor, in order: each item of `dependencies`, then each id of
 * `depends_on`. A predecessor named twice appears twice, which is what lets a strict reader refuse
 * the record.
 *
 * @param {unknown} record
 * @returns {string[]}
 */
export function namedPredecessors(record) {
  if (!isRecord(record)) return [];
  /** @type {string[]} */
  const named = [];
  for (const item of listOf(record.dependencies)) {
    const id = isRecord(item) ? idOf(item.migration) : null;
    if (id !== null) named.push(id);
  }
  for (const value of listOf(record.depends_on)) {
    const id = idOf(value);
    if (id !== null) named.push(id);
  }
  return named;
}

/**
 * The predecessors of a migration record, each once: the items of `dependencies` in their order,
 * then the ids of `depends_on` the list does not already name. The first item naming a predecessor
 * gives its reason; a predecessor only `depends_on` names takes the first entry of
 * `depends_on_reasons` naming it. An entry of `depends_on_reasons` whose id `depends_on` does not
 * list adds no predecessor.
 *
 * @param {unknown} record
 * @returns {Array<{ migration: string, reason?: string }>}
 */
export function migrationDependencies(record) {
  if (!isRecord(record)) return [];
  /** @type {Map<string, { migration: string, reason?: string }>} */
  const byId = new Map();

  for (const item of listOf(record.dependencies)) {
    if (!isRecord(item)) continue;
    const id = idOf(item.migration);
    if (id === null) continue;
    if (byId.has(id)) continue;
    const reason = reasonOf(item.reason);
    byId.set(id, reason === undefined ? { migration: id } : { migration: id, reason });
  }

  /** @type {Map<string, string>} */
  const olderReasons = new Map();
  for (const entry of listOf(record.depends_on_reasons)) {
    if (!isRecord(entry)) continue;
    const id = idOf(entry.migration);
    const reason = reasonOf(entry.reason);
    if (id === null) continue;
    if (reason === undefined) continue;
    if (olderReasons.has(id)) continue;
    olderReasons.set(id, reason);
  }
  for (const value of listOf(record.depends_on)) {
    const id = idOf(value);
    if (id === null) continue;
    if (byId.has(id)) continue;
    const reason = olderReasons.get(id);
    byId.set(id, reason === undefined ? { migration: id } : { migration: id, reason });
  }

  return [...byId.values()];
}

/**
 * The ids of a migration record's predecessors, each once, in the order `migrationDependencies`
 * gives them.
 *
 * @param {unknown} record
 * @returns {string[]}
 */
export function predecessorIds(record) {
  return migrationDependencies(record).map((dependency) => dependency.migration);
}
