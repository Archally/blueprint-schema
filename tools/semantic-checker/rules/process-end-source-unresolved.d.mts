import type { ProcessRouteInput } from './process-route-input.mjs';

export function unresolvedProcessEndSources(input: ProcessRouteInput): Array<{
  path: string; reference: string; status: 'unresolved' | 'ambiguous'; name: unknown;
}>;
