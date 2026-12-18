export interface CatalogDocument {
  relFile: string;
  data: unknown;
}

export type CatalogStatus = "resolved" | "ambiguous" | "unresolved" | "unavailable";

export interface CatalogResolution {
  status: CatalogStatus;
  declarations: Array<{ relFile: string; entry: Record<string, unknown> }>;
}

export interface ReferenceCatalogIndex {
  (definitions: Iterable<string>, value: string, unique?: boolean): CatalogStatus;
  lookup(definitions: Iterable<string>, value: string, unique?: boolean): CatalogResolution;
  resolveKind(kind: string, value: string): CatalogStatus | "wrong-kind";
}

export function indexReferenceCatalogs(
  documents: CatalogDocument[],
  options?: { legacyOperationLists?: boolean },
): ReferenceCatalogIndex;
