import type { activityCausesWithoutRoutes } from './activity-cause-without-route.mjs';

export function userStoryUseCaseBacklinks(
  ...args: Parameters<typeof activityCausesWithoutRoutes>
): Array<{ useCase: string; carried: boolean }>;
