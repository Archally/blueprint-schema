export function isDomainKeyRef(reference: string): boolean;

export function sourceScope(path: string | null | undefined, scope?: unknown): {
  file: string | undefined;
  folder: string | undefined;
  declaredScope: string | undefined;
  referenceScope: string | undefined;
};

export function indexOperationKeys<Declaration>(entries: Iterable<{
  file?: string | null;
  scope?: unknown;
  key?: string;
  declaration: Declaration;
}>): {
  canonical: Map<string, Declaration[]>;
  effective: Map<string, Declaration[]>;
};
