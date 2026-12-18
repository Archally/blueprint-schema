import type { activityCausesWithoutRoutes } from './activity-cause-without-route.mjs';

type Model = Parameters<typeof activityCausesWithoutRoutes>[0];
type Predicate = (...args: Parameters<typeof activityCausesWithoutRoutes>) => { ok: boolean };

export interface CoverageGraph {
  entities: readonly { id: string; type: string; displayId?: string }[];
  relations: readonly {
    type: string;
    source?: string;
    target?: string;
    source_entity_id?: string;
    target_entity_id?: string;
  }[];
}

export function testOwnedCoverage(model: CoverageGraph): {
  testsByTarget: ReadonlyMap<string, ReadonlySet<string>>;
  targetsByTest: ReadonlyMap<string, ReadonlySet<string>>;
};

export function operationContextIds(model: Model, operationId: string): string[];
export const operationIsBound: Predicate;
export const payloadModelIsBound: Predicate;
export const ruleIsValidated: Predicate;
export const testValidatesDeclaration: Predicate;
