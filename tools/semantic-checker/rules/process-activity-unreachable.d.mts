import type { ProcessRouteInput } from './process-route-input.mjs';
import type { traverseProcessRoutes } from './process-route-traversal.mjs';

export function unreachableProcessActivities(
  input: ProcessRouteInput,
  walk?: ReturnType<typeof traverseProcessRoutes>,
): Array<ProcessRouteInput['activities'][number] & { id: string }>;
