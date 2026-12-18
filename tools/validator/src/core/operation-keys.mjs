// @ts-check

/** @param {string} reference */
export function isDomainKeyRef(reference) {
  return /^[a-z][a-z0-9-]*:[a-z][a-zA-Z0-9]*$/.test(reference);
}

/**
 * Source location and reference scope are separate facts about a model-relative file.
 * @param {string | null | undefined} path
 * @param {unknown} [scope]
 */
export function sourceScope(path, scope) {
  const segments = (path ?? "").replaceAll("\\", "/").split("/")
    .filter(segment => segment !== "" && segment !== ".");
  const file = segments.at(-1);
  const folder = segments.length > 1 && !segments.includes("..") ? segments[0] : undefined;
  const declaredScope = typeof scope === "string" ? scope.trim() || undefined : undefined;
  return { file, folder, declaredScope, referenceScope: declaredScope ?? folder };
}

/**
 * Keep every claim in the winning tier so each reader can report ambiguity.
 * The legacy tier includes the historical `default` alias for root documents.
 * @template Declaration
 * @param {Iterable<{ file?: string | null, scope?: unknown, key?: string, declaration: Declaration }>} entries
 */
export function indexOperationKeys(entries) {
  /** @type {Map<string, Declaration[]>} */
  const canonical = new Map();
  /** @type {Map<string, Declaration[]>} */
  const legacy = new Map();

  /** @param {Map<string, Declaration[]>} tier @param {string} alias @param {Declaration} declaration */
  function register(tier, alias, declaration) {
    const claims = tier.get(alias);
    if (claims) claims.push(declaration);
    else tier.set(alias, [declaration]);
  }

  for (const { file, scope, key, declaration } of entries) {
    if (!key) continue;
    const { folder, referenceScope } = sourceScope(file, scope);
    const legacyScope = folder ?? "default";
    if (referenceScope) register(canonical, `${referenceScope}:${key}`, declaration);
    if (legacyScope !== referenceScope) register(legacy, `${legacyScope}:${key}`, declaration);
  }
  const effective = new Map(canonical);
  for (const [alias, claims] of legacy) {
    if (!effective.has(alias)) effective.set(alias, claims);
  }
  return { canonical, effective };
}
