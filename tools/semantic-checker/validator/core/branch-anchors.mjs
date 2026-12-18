// @ts-check

/**
 * Index authored labels once per main scenario. The index is the zero-based occurrence
 * in the supplied scenario. A display position can explain a failed lookup, never resolve it.
 * @template {{step?: unknown}} Step
 * @param {readonly (Step | null | undefined)[]} mainScenario
 */
export function createBranchAnchorLookup(mainScenario) {
  /** @type {Map<number, {mainStep: Step, index: number, matchCount: number}>} */
  const labels = new Map();
  mainScenario.forEach((mainStep, index) => {
    const label = mainStep?.step;
    if (!mainStep || typeof label !== "number" || !Number.isInteger(label)) return;
    const entry = labels.get(label);
    if (entry) entry.matchCount++;
    else labels.set(label, { mainStep, index, matchCount: 1 });
  });

  /** @param {unknown} label */
  return function resolveBranchAnchor(label) {
    if (typeof label !== "number" || !Number.isInteger(label)) {
      return { status: "unanchored", reason: "absent", matchCount: 0 };
    }
    const entry = labels.get(label);
    if (entry?.matchCount === 1) return { status: "matched", ...entry };
    if (entry) return { status: "unanchored", reason: "duplicate", matchCount: entry.matchCount };
    const stepAtPosition = mainScenario[label - 1];
    if (stepAtPosition && !Number.isInteger(stepAtPosition.step)) {
      return { status: "unanchored", reason: "positional-only", matchCount: 0 };
    }
    return { status: "unanchored", reason: "absent", matchCount: 0 };
  };
}
