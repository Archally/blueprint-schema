interface Entity {
  id: string;
  type: string;
  displayId?: string;
  fileOrigin?: string;
  data?: Record<string, unknown> | undefined;
}

interface Relation {
  type: string;
  source_entity_id: string;
  target_entity_id: string;
}

export function activityCausesWithoutRoutes(
  model: { entities: readonly Entity[]; relations: readonly Relation[] },
  subject: Entity,
): Array<{ producer: string; consumer: string; from: string[]; to: string[] }>;
