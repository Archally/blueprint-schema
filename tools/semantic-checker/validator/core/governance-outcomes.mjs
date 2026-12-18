// @ts-check
import { isRecord } from "./record.mjs";
import { ID_RE } from "./references.mjs";

/** @typedef {ReturnType<import("./reference-catalogs.mjs").indexReferenceCatalogs>["lookup"]} Lookup */
const testSuites = new Set(["happy_path", "edge_cases", "error_cases"]);

/** @param {string} relFile @param {(string | number)[]} path @param {string} rule @param {string} problem */
function warning(relFile, path, rule, problem) {
  const location = path.map((part) => typeof part === "number" ? `[${part}]` : part).join(".");
  return {
    file: relFile, rule, source: { relFile, path, target: /** @type {const} */ ("value") },
    message: `[${rule}] ${problem} at ${relFile}.${location}`,
  };
}

/** @param {string} relFile @param {unknown[]} decisions @param {Lookup} lookup @param {RegExp} idPattern */
export function decisionOptionWarnings(relFile, decisions, lookup, idPattern) {
  const warnings = [];
  decisions.forEach((decision, decisionIndex) => {
    if (!isRecord(decision) || !isRecord(decision.rationale)) return;
    const { rationale } = decision;
    const path = ["decisions", decisionIndex, "rationale"];
    const options = Array.isArray(rationale.options) ? rationale.options : [];
    const seen = new Set();
    options.forEach((option, optionIndex) => {
      if (!isRecord(option) || typeof option.id !== "string" || !idPattern.test(option.id)) return;
      if (seen.has(option.id)) {
        warnings.push(warning(relFile, [...path, "options", optionIndex, "id"], "decision-option-id-duplicate",
          `Option ID '${option.id}' is already declared in this decision`));
      }
      seen.add(option.id);
    });

    const id = rationale.chosen_option_ref;
    if (typeof id !== "string" || !idPattern.test(id)) return;
    const sourcePath = [...path, "chosen_option_ref"];
    const target = lookup(["decision_option_id"], id, true, { relFile, entry: rationale });
    if (target.status !== "resolved") {
      warnings.push(warning(relFile, sourcePath, "chosen-option-reference",
        `'${id}' must name one structured option in this decision`));
      return;
    }

    const questions = target.declarations[0].entry.open_questions;
    if ((decision.status === "accepted" || decision.status === "landed")
      && Array.isArray(questions) && questions.some((question) => typeof question === "string" && question.trim())) {
      warnings.push(warning(relFile, sourcePath, "chosen-option-open-questions",
        `Selected option '${id}' still has open questions in this ${decision.status} decision`));
    }
  });
  return warnings;
}

/** @param {(string | number)[]} path */
export function isTransitionOutcomeReference(path) {
  return path.length === 6 && typeof path[0] === "string" && testSuites.has(path[0])
    && typeof path[1] === "number" && path[2] === "expected_result" && path[3] === "transition_outcomes"
    && typeof path[4] === "number" && path[5] === "transition_ref";
}

/** @param {string} relFile @param {Record<string, unknown>} record @param {Lookup} lookup */
export function transitionOutcomeWarnings(relFile, record, lookup) {
  const warnings = [];
  for (const suite of testSuites) {
    const cases = record[suite];
    if (!Array.isArray(cases)) continue;
    cases.forEach((testCase, caseIndex) => {
      if (!isRecord(testCase) || !isRecord(testCase.expected_result)) return;
      const { transition_outcomes: outcomes } = testCase.expected_result;
      if (!Array.isArray(outcomes)) return;
      const links = isRecord(testCase.validates) && Array.isArray(testCase.validates.transitions)
        ? testCase.validates.transitions : [];
      const seen = new Set();
      outcomes.forEach((row, rowIndex) => {
        if (!isRecord(row) || typeof row.transition_ref !== "string" || !ID_RE.test(row.transition_ref)) return;
        const id = row.transition_ref;
        const target = lookup(["transition_ref"], id);
        const path = [suite, caseIndex, "expected_result", "transition_outcomes", rowIndex, "transition_ref"];
        if (target.status !== "resolved" || target.declarations.length !== 1) {
          warnings.push(warning(relFile, path, "transition-outcome-reference", `'${id}' must name one declared transition`));
        } else if (!links.includes(id)) {
          warnings.push(warning(relFile, path, "transition-outcome-reference", `'${id}' must also appear in validates.transitions`));
        }
        if (seen.has(id)) {
          warnings.push(warning(relFile, path, "transition-outcome-duplicate", `'${id}' already has an outcome in this test case`));
        }
        seen.add(id);
      });
    });
  }
  return warnings;
}
