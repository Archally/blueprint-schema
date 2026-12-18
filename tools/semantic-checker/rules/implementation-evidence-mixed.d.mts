interface RepositoryModel {
  metadata?: { repositories?: Record<string, unknown> | null | undefined } | null | undefined;
}

export function declaredRepositoryKeys(model?: RepositoryModel | null): ReadonlySet<string>;
export function isPortableCodePath(path: unknown, repositoryKeys?: ReadonlySet<string>): boolean;
export function implementationEvidenceMixed(
  model: RepositoryModel | null | undefined,
  subject: { data?: Record<string, unknown> | null | undefined },
): { ok: true } | { ok: false; context: { positive: string; gaps: string } };
