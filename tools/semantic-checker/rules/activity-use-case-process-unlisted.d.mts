import type { activityCausesWithoutRoutes } from './activity-cause-without-route.mjs';

export function unbackedActivityUseCases(
  ...args: Parameters<typeof activityCausesWithoutRoutes>
): Array<{ activity: string; useCase: string }>;
