import type { ProcessRouteInput } from './process-route-input.mjs';

export function gatewaysWithoutBranches(input: ProcessRouteInput): Array<{ id: string; path: string; total: number }>;
