export function orderMigrations<T extends { id: string; dependsOn: readonly string[] }>(
  entries: readonly T[],
  options?: { allowExternal?: boolean },
): { ordered: T[]; blocked: T[]; cycles: string[][] };
