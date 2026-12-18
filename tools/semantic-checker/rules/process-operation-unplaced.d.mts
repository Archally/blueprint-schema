import type { activityCausesWithoutRoutes } from './activity-cause-without-route.mjs';

type Model = Parameters<typeof activityCausesWithoutRoutes>[0];
type Subject = Parameters<typeof activityCausesWithoutRoutes>[1];

export function leavesLocalProcess(model: Model, operation: Subject): boolean;
export function processOperationParticipation(model: Model, subject: Subject): {
  outside: Array<{ id: string; label: string }>;
  withoutLane: Array<{ id: string; label: string; path: string }>;
};
