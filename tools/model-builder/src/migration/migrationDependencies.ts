/**
 * The migrations a migration waits for, read from either way a record can state them - see
 * `../migration-dependencies.mjs`, which the graph's relation resolver, the migration loader and the
 * tracked command line all read through.
 */
export { migrationDependencies, namedPredecessors, predecessorIds } from '../migration-dependencies.mjs';
export type { MigrationDependency } from '../migration-dependencies.mjs';
