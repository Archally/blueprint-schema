interface Declaration {
  id: string;
  item: Record<string, unknown>;
  location: string;
}

function declarationOf(value: unknown, location: string): Declaration[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const item = value as Record<string, unknown>;
  if (item.id == null) return [];
  return [{ id: String(item.id), item, location }];
}

/** The authored ID is the display ID exposed by node lookup. */
export function decisionDeclarations(data: Record<string, unknown>): Declaration[] {
  if (!Array.isArray(data.decisions)) return [];
  return data.decisions.flatMap((item, index) => declarationOf(item, `decisions.[${index}]`));
}

/** Both migration document types use these declarations. Change payloads declare no nodes. */
export function migrationDeclarations(data: Record<string, unknown>): Array<Declaration & {
  genre: 'register' | 'change-program';
}> {
  const register = Array.isArray(data.migrations)
    ? data.migrations.flatMap((item, index) => declarationOf(item, `migrations.[${index}]`))
    : [];
  return [
    ...register.map((entry) => ({ ...entry, genre: 'register' as const })),
    ...declarationOf(data.migration, 'migration').map((entry) => ({ ...entry, genre: 'change-program' as const })),
  ];
}
