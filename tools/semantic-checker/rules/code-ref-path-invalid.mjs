/**
 * Check only authored syntax. Local readers still establish real path containment.
 * A prefix before `#` is portable in `org/repo` form or when the model declares it as a `repositories` key.
 * @param {unknown} path
 * @param {ReadonlySet<string>} [repositoryKeys]
 */
export function isPortableCodePath(path, repositoryKeys = new Set()) {
  if (typeof path !== 'string' || path.trim() !== path || /[\u0000-\u001f\u007f]/.test(path)) {
    return false;
  }
  const reference = path.replace(/#L[1-9]\d*(?:-L[1-9]\d*)?$/, '');
  const [first = '', file, extra] = reference.split('#');
  if (extra !== undefined) return false;
  if (file !== undefined) {
    const parts = first.split('/');
    const slashQualified = /^[\w.-]+\/[\w.-]+$/.test(first);
    if (parts.some(part => part === '.' || part === '..')) return false;
    if (!slashQualified && !repositoryKeys.has(first)) return false;
  }
  const relativePath = file ?? first;
  if (/^(?:[a-z][a-z0-9+.-]*:|[\\/])/i.test(relativePath)) return false;
  const segments = relativePath.split(/[\\/]/);
  return !segments.includes('..') && segments.some(segment => segment && segment !== '.');
}

/** @param {{metadata?: {repositories?: Record<string, unknown> | null} | null} | null | undefined} model */
export function declaredRepositoryKeys(model) {
  const repositories = model?.metadata?.repositories;
  if (!repositories || typeof repositories !== 'object') return new Set();
  return new Set(Object.keys(repositories));
}

/** @param {any} model @param {{data?: Record<string, unknown> | null}} subject */
export function codeRefPathInvalid(model, subject) {
  const references = subject.data?.code_refs;
  if (!Array.isArray(references)) return { ok: true };
  const repositoryKeys = declaredRepositoryKeys(model);
  const fields = references.flatMap((reference, index) =>
    isPortableCodePath(reference?.path, repositoryKeys) ? [] : [`code_refs[${index}].path`]);
  return fields.length ? { ok: false, context: { fields: fields.join(', ') } } : { ok: true };
}
