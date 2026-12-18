import type { ProcessRouteInput } from './process-route-input.mjs';

export function activityForksWithoutGateway(input: ProcessRouteInput): Array<{ id: string; branches: string[] }>;
