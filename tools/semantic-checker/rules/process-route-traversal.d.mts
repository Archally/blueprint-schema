import type { ProcessRouteInput } from './process-route-input.mjs';

export function traverseProcessRoutes(input: ProcessRouteInput, options?: { stopAt?: string }): {
  reached: ReadonlySet<string>;
  reachedEnds: ReadonlySet<string>;
  complete: boolean;
};
