import type { ProcessRouteInput } from './process-route-input.mjs';

export function parallelJoinAssessments(input: ProcessRouteInput): Array<{
  id: string;
  path: string;
  targets: string[];
  status: 'matched' | 'unmatched' | 'uncertain';
}>;
