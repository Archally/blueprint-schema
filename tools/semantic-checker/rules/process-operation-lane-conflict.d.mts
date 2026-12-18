interface Entity {
  id: string;
  type: string;
  displayId?: string;
  fileOrigin?: string;
  data?: Record<string, unknown> | undefined;
}

type LaneConflict = { operation: string; assignments: string[] }
  | { operation: string; activity: string; path: string; activityLane: number; assignment: string };

export function processOperationLaneConflicts(model: { entities: readonly Entity[] }, subject: Entity): LaneConflict[];
