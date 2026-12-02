/** One predecessor, with the reason its migration states for waiting on it. */
export interface MigrationDependency { migration: string; reason?: string }
export function namedPredecessors(record: unknown): string[];
export function migrationDependencies(record: unknown): MigrationDependency[];
export function predecessorIds(record: unknown): string[];
