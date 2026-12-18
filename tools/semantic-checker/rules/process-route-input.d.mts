type ResolutionStatus = 'resolved' | 'unresolved' | 'ambiguous' | 'malformed';

interface Activity {
  id: string | undefined;
  role: string;
  data: Record<string, unknown>;
  path: string;
}

interface Route {
  reference: unknown;
  target?: Activity;
  status: ResolutionStatus;
  path: string;
  origin?: string;
}

export interface ProcessRouteInput {
  activities: Array<Activity & { status: ResolutionStatus; successors: Array<Route & { condition?: unknown }> }>;
  starts: Array<Route & { id: string; trigger?: unknown }>;
  ends: Array<{
    data: Record<string, unknown>;
    path: string;
    attachments: Array<Omit<Route, 'target'> & { source?: Activity }>;
  }>;
}

export function processRouteInput(data: Record<string, unknown>): ProcessRouteInput;

export function distinctSuccessorRoutes(
  successors: ProcessRouteInput['activities'][number]['successors'],
): Array<Route & { target: Activity; condition: string }>;

export function endsBySource(
  ends: ProcessRouteInput['ends'],
  options?: { statedOnly?: boolean },
): ReadonlyMap<string, ProcessRouteInput['ends']>;
