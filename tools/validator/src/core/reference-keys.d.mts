/** Which keys hold a typed reference, derived from a schema tree - see reference-keys.mjs. */
export interface ReferenceKeys {
  /** `parent/key` -> the reference definitions the schema types it as. */
  pairs: Map<string, Set<string>>;
  /** Every key that is a reference under at least one parent or exact schema path. */
  keys: Set<string>;
  readonly declaredIdBands?: ReadonlyMap<string, { pattern: string; where: string }>;
  isReference(parent: string, key: string): boolean;
  isReferenceAt(schemaFile: string | null, sourcePath: Array<string | number>, key: string, parent: string): boolean;
  defsOf(parent: string, key: string): Set<string>;
  defsOfAt(schemaFile: string | null, sourcePath: Array<string | number>, key: string, parent: string): Set<string>;
  /** The `scope:key` spelling is legal under this parent and key. */
  acceptsKeyedForm(parent: string, key: string): boolean;
  acceptsKeyedFormAt(schemaFile: string | null, sourcePath: Array<string | number>, key: string, parent: string): boolean;
  isKeyReference(parent: string, key: string): boolean;
  /** The same tree read at a schema position, for bodies the document schema leaves open. */
  schema?: SchemaReferenceReader;
}

/** A schema tree's reference definitions, read at a schema position - see reference-keys.mjs. */
export interface SchemaReferenceReader {
  hasFile(file: string): boolean;
  resolve(ref: string, fromFile: string): { file: string; name: string | null; schema: any } | null;
  refDefsOf(schema: unknown, fromFile: string): string[];
  definitionsAt(file: string, path: Array<string | number>, value: string, document?: unknown): Set<string>;
}

/** @param registry schema documents keyed by path relative to the schema root, POSIX separators. */
export function deriveReferenceKeys(registry: Map<string, unknown>): ReferenceKeys;

/** @param registry schema documents keyed by path relative to the schema root, POSIX separators. */
export function schemaReferenceReader(registry: Map<string, unknown>): SchemaReferenceReader;
