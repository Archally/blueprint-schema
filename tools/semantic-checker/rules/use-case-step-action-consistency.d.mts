import type { CheckableModel } from '@archally/semantic-checker';
import type { ActivityOccurrenceInventory } from '../validator/core/activity-occurrences.mjs';

export type { ActivityOccurrenceInventory };
export function activityOccurrenceCandidates(model: CheckableModel): ActivityOccurrenceInventory;

interface Entity {
  id: string;
  type: string;
  displayId: string;
  fileOrigin?: string;
  data?: Record<string, unknown> | undefined;
}

type ScenarioField = 'main_scenario' | 'extensions' | 'alternative_flows';

export function useCaseStepActionScreenMismatches(model: { entities: readonly Entity[] }, subject: Entity): Array<{
  field: ScenarioField;
  index: number;
  path: [ScenarioField, number] | ['extensions' | 'alternative_flows', number, 'steps', number];
  step: string;
  action: string;
  action_screen: string;
  step_screen: string;
}>;
