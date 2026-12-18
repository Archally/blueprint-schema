import type { activityCausesWithoutRoutes } from './activity-cause-without-route.mjs';

export function triggerOutsideStart(
  ...args: Parameters<typeof activityCausesWithoutRoutes>
): { ok: boolean; context?: { triggers: string } };
