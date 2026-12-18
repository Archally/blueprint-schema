/** Prefix identifying a generic root scope warning. */
export const ROOT_SCOPE_PREFIX: "Root-level scope:";
export const ROOT_ARCH_SCOPE_RULE: "root-architecture-scope";

/** A file at the model root whose `scope:` names no slice of the model. */
export interface RootScopeFinding {
  /** Path relative to the model root. */
  file: string;
  /** The `scope:` value as written. */
  scope: string;
  /** Whether the file declares `decisions`, so the message can name `decision_scope`. */
  holdsDecisions: boolean;
  rule?: typeof ROOT_ARCH_SCOPE_RULE;
}

/** The slices a model has: the first path segment of every file below the model root. */
export function modelSlices(documents: Array<{ relFile: string }>): Set<string>;

/** Warn on a scope on root architecture or an unknown scope on other root files. */
export function rootScopeFindings(documents: Array<{ relFile: string; data: unknown }>): RootScopeFinding[];

/** The sentence every surface prints for one finding. */
export function rootScopeMessage(finding: RootScopeFinding): string;
