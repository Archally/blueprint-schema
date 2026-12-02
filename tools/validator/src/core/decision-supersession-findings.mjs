// @ts-check
/**
 * Warnings about how decisions state a replacement, from the shared pairing (`decision-supersession.mjs`).
 *
 * The replacing decision states a replacement in `links.supersedes`. Three statements are reported,
 * all as warnings, because each is accepted by the schema and none stops the model from being read:
 *
 * - a pair stated only in the older decision's `links.superseded_by`: the link is still read, and the
 *   warning names the decision whose `links.supersedes` should carry it;
 * - a decision naming itself in either list, which relates nothing and is not read as a link;
 * - two decisions that each replace the other, which no reading can satisfy.
 *
 * A reference that names no single decision is not reported here: the reference check already
 * reports it. A reference resolves among the decisions the model declares, by its exact string.
 */

import { indexDeclarations, resolveReference } from "./ref-resolve.mjs";
import { resolveDecisionSupersession } from "./decision-supersession.mjs";
import { detectSchemaType } from "./schema-types.mjs";

/**
 * @param {Array<{ relFile: string, data: unknown }>} documents every readable model document
 * @returns {{ warnings: Array<{ file: string, message: string }> }}
 */
export function decisionSupersessionFindings(documents) {
  /** @type {Map<string, { id: string, file: string }>} */
  const declared = new Map();
  const decisions = [];
  for (const { relFile, data } of documents) {
    if (detectSchemaType(relFile) !== "decisions" || !data || typeof data !== "object") continue;
    const list = /** @type {Record<string, unknown>} */ (data).decisions;
    if (!Array.isArray(list)) continue;
    list.forEach((item, index) => {
      if (!item || typeof item !== "object" || typeof item.id !== "string" || !item.id) return;
      const handle = `${relFile}#/decisions/${index}`;
      const links = item.links && typeof item.links === "object" ? item.links : {};
      declared.set(handle, { id: item.id, file: relFile });
      decisions.push({ handle, id: item.id, supersedes: links.supersedes, superseded_by: links.superseded_by });
    });
  }
  if (decisions.length === 0) return { warnings: [] };

  const index = indexDeclarations(decisions.map(({ id, handle }) => ({ id, handle })));
  const result = resolveDecisionSupersession(decisions, (reference) => resolveReference(index, reference));
  const idOf = (/** @type {string} */ handle) => declared.get(handle)?.id ?? handle;
  const fileOf = (/** @type {string} */ handle) => declared.get(handle)?.file ?? "(model)";

  /** @type {Array<{ file: string, message: string }>} */
  const warnings = [];
  for (const pair of result.reverseOnly) {
    const older = idOf(pair.older);
    const newer = idOf(pair.newer);
    const file = fileOf(pair.older);
    warnings.push({
      file,
      message:
        `[${file}] Decision '${older}' lists '${pair.superseded_by[0]}' in links.superseded_by, and '${newer}' ` +
        `does not list '${older}' in links.supersedes. The link is still read; add '${older}' to the ` +
        `links.supersedes of '${newer}', where a replacement is stated.`,
    });
  }
  for (const contradiction of result.contradictions) {
    if (contradiction.kind === "self") {
      const file = fileOf(contradiction.handle);
      warnings.push({
        file,
        message:
          `[${file}] Decision '${idOf(contradiction.handle)}' names itself in links.${contradiction.field}; ` +
          `a decision cannot replace itself, so this entry is not read as a link.`,
      });
      continue;
    }
    const [first, second] = contradiction.handles;
    const file = fileOf(first);
    warnings.push({
      file,
      message:
        `[${file}] Decisions '${idOf(first)}' and '${idOf(second)}' each state that it replaces the other; ` +
        `keep the statement that is true.`,
    });
  }
  return { warnings };
}
