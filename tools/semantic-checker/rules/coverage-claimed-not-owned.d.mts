import type { CoverageGraph } from './coverage-evidence.mjs';

export const CLAIM_RELATIONS: Readonly<Record<string, string>>;

interface ReverseCoverageClaim {
  requirementId: string;
  testCaseId: string;
  field: string;
  resolved: boolean;
  owned: boolean;
  unsupported: boolean;
}

export function reverseCoverageClaims(model: CoverageGraph): {
  claims: readonly ReverseCoverageClaim[];
  unsupportedByRequirement: ReadonlyMap<string, readonly string[]>;
};

export function coverageClaimedNotOwned(model: CoverageGraph, subject: { id: string }):
  { ok: true } | { ok: false; context: { claims: readonly string[] } };
