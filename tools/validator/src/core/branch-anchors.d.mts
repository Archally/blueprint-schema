export type BranchAnchorFailureReason = "absent" | "duplicate" | "positional-only";

export type BranchAnchorResult<Step> =
  | { status: "matched"; mainStep: Step; index: number; matchCount: number }
  | { status: "unanchored"; reason: BranchAnchorFailureReason; matchCount: number };

export function createBranchAnchorLookup<Step extends { step?: unknown }>(
  mainScenario: readonly (Step | null | undefined)[],
): (label: unknown) => BranchAnchorResult<Step>;
