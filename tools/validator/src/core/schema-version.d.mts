export const SCHEMA_TARGET_RULE: 'schema-target-newer-than-installed';
export function declaredSchemaTarget(data: unknown): string | undefined;
export function rootSchemaTarget(documents: ReadonlyArray<{relFile: string; data: unknown}>): string | undefined;
export function canonicalSchemaLine(value: unknown): string | undefined;
export function installedSchemaRelease(metamodel: unknown, supportsLine?: (line: string) => boolean): string | undefined;
export function compareVersionParts(left: readonly string[], right: readonly string[]): -1 | 0 | 1;
export function schemaTargetAdvisory(target: string | undefined, release: string | undefined, options?: SchemaTargetOptions): string | undefined;

export interface SchemaTargetOptions {
  supportsLine?: (line: string) => boolean;
  root?: string;
  suite?: string;
}
export interface SchemaVersionReport {
  declaredSchemaVersion: string | null;
  installedSchemaRelease: string | null;
  modelRevision: string | null;
  schemaTargetAdvisories: { rule: typeof SCHEMA_TARGET_RULE; message: string }[];
}
export function schemaVersionReport(data: unknown, release: string | undefined, options?: SchemaTargetOptions): SchemaVersionReport;
