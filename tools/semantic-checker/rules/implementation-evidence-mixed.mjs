import { declaredRepositoryKeys, isPortableCodePath } from './code-ref-path-invalid.mjs';
import { GAP_ROLE } from './implementation-as-is-without-code-refs.mjs';
import { PLANNED_ROLE } from './implementation-to-be-with-code-refs.mjs';

export { declaredRepositoryKeys, isPortableCodePath };

/**
 * @param {Parameters<typeof declaredRepositoryKeys>[0]} model
 * @param {{data?: Record<string, unknown> | null}} subject
 */
export function implementationEvidenceMixed(model, subject) {
  const data = subject.data ?? {};
  if (data.implementation === 'wip') return { ok: true };

  const repositoryKeys = declaredRepositoryKeys(model);
  const positive = [];
  const gaps = [];
  for (const key of ['code_refs', 'iac_refs']) {
    const references = data[key];
    if (!Array.isArray(references)) continue;
    for (const [index, reference] of references.entries()) {
      if (key === 'code_refs' && !isPortableCodePath(reference?.path, repositoryKeys)) continue;
      if (key === 'iac_refs' && !reference?.locator) continue;
      const field = `${key}[${index}]`;
      if (reference.role === GAP_ROLE) gaps.push(field);
      if (reference.role !== GAP_ROLE && reference.role !== PLANNED_ROLE) positive.push(field);
    }
  }
  if (!positive.length || !gaps.length) return { ok: true };
  return { ok: false, context: { positive: positive.join(', '), gaps: gaps.join(', ') } };
}
