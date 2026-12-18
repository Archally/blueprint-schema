// @ts-check
/**
 * A file at the model root whose `scope:` names no slice of the model.
 *
 * A file's `scope:` says which slice (bounded context) the file belongs to. A slice is a top-level
 * directory of the model, and the validator already reads a file's slice from its first path
 * segment, so a file nested in a slice has a slice whether or not it says so. A file at the model
 * root belongs to no slice: a `scope:` there that names one of the model's slices is a statement the
 * reader can check, and one that names none is a namespace with no slice behind it. Ids keyed by
 * `scope:key` are declared under that name, so the value is not inert.
 *
 * A warning, never an error: the schema accepts the key on every layer file and requires it on
 * none, so the finding changes no accepted document. A decision about a cross-cutting area or the
 * whole system says so with its own `decision_scope`, which is a named scope rather than a slice.
 *
 * Both validators call this module, the standalone one and the model server's, so one model gets
 * one set of findings in one wording.
 */

import { folderScopeOf } from "./declaration-integrity.mjs";
import { detectSchemaType } from "./schema-types.mjs";

/** Prefix identifying a generic root scope warning. */
export const ROOT_SCOPE_PREFIX = "Root-level scope:";
export const ROOT_ARCH_SCOPE_RULE = "root-architecture-scope";

/**
 * The slices a model has: the first path segment of every file below the model root.
 *
 * @param {Array<{ relFile: string }>} documents
 * @returns {Set<string>}
 */
export function modelSlices(documents) {
  const slices = new Set();
  for (const { relFile } of documents) {
    const scope = folderScopeOf(relFile);
    if (scope) slices.add(scope);
  }
  return slices;
}

/**
 * Root architecture declares systems and cannot carry a scope. Other root files may name a
 * known slice. Nested files can carry scope.
 *
 * @param {Array<{ relFile: string, data: unknown }>} documents the parsed model files, paths relative to the model root
 * @returns {Array<import("./root-scope.mjs").RootScopeFinding>}
 */
export function rootScopeFindings(documents) {
  const slices = modelSlices(documents);
  const findings = [];
  for (const { relFile, data } of documents) {
    if (folderScopeOf(relFile) !== null) continue;
    if (!data || typeof data !== "object" || Array.isArray(data)) continue;
    const record = /** @type {Record<string, unknown>} */ (data);
    if (typeof record.scope !== "string") continue;
    if (detectSchemaType(relFile) === "arch") {
      findings.push({ file: relFile, scope: record.scope, holdsDecisions: false, rule: ROOT_ARCH_SCOPE_RULE });
      continue;
    }
    if (slices.has(record.scope)) continue;
    findings.push({ file: relFile, scope: record.scope, holdsDecisions: Array.isArray(record.decisions) });
  }
  return findings;
}

/**
 * The sentence every surface prints for one finding.
 *
 * @param {import("./root-scope.mjs").RootScopeFinding} finding
 * @returns {string}
 */
export function rootScopeMessage(finding) {
  if (finding.rule === ROOT_ARCH_SCOPE_RULE) {
    return `[${finding.rule}] [${finding.file}] Root-level architecture declares scope '${finding.scope}'. Remove \`scope:\` from the root file or move the scoped fragment to its slice.`;
  }
  const decisions = finding.holdsDecisions
    ? " A decision states the scope it applies to with its own `decision_scope`."
    : "";
  return (
    `${ROOT_SCOPE_PREFIX} [${finding.file}] declares scope '${finding.scope}', which names no slice of ` +
    `this model. A file at the model root belongs to no slice: remove \`scope:\`.${decisions}`
  );
}
