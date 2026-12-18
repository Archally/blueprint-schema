export function recursiveCallTargets(
  callers: ReadonlyMap<string, ReadonlySet<string>>,
  subjectId: string,
  targets: readonly string[],
): ReadonlySet<string>;
