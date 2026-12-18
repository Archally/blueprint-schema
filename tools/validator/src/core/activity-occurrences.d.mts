export type AuthoredRecord = Record<string, unknown>;
export type ScenarioField = 'main_scenario' | 'alternative_flows' | 'extensions';
type DeclarationKind = 'Process' | 'UseCase' | 'Operation' | 'Screen' | 'UIAction';

export interface OccurrenceDeclaration {
  kind: DeclarationKind;
  id: string;
  scope?: string;
  file?: string;
  key?: string;
  data: AuthoredRecord;
}

export interface OccurrenceFacts {
  operation?: OccurrenceDeclaration;
  action?: OccurrenceDeclaration;
  screen?: OccurrenceDeclaration;
  screenSource?: 'step' | 'action';
  operationDisagreement?: { action: string; step_operation: string; action_operations: string };
  screenDisagreement?: { action: string; action_screen: string; step_screen: string };
}

type FailedOccurrenceStatus = 'invalid-tuple' | 'linked-local-facts' | 'missing-process'
  | 'ambiguous-process' | 'unlisted-process' | 'activity-ownership' | 'duplicate-step' | 'missing-step'
  | 'invalid-source-facts';

export type OccurrenceResolution =
  | { status: 'standalone'; row: AuthoredRecord; facts: OccurrenceFacts }
  | {
    status: 'resolved';
    row: AuthoredRecord;
    process: OccurrenceDeclaration;
    activity: AuthoredRecord;
    step: AuthoredRecord;
    facts: OccurrenceFacts;
  }
  | { status: FailedOccurrenceStatus; message: string };

export interface OccurrenceResolver {
  lookup(kind: Exclude<DeclarationKind, 'UseCase'>, reference: unknown, source: OccurrenceDeclaration):
    | { status: 'resolved'; declaration: OccurrenceDeclaration }
    | { status: 'missing' | 'ambiguous'; declaration?: never };
  lookupListedProcess(reference: unknown): ReturnType<OccurrenceResolver['lookup']>;
  listedProcesses(useCase: OccurrenceDeclaration): Set<OccurrenceDeclaration>;
  facts(row: AuthoredRecord, source: OccurrenceDeclaration, operationField?: 'operation' | 'operation_ref'): OccurrenceFacts;
  resolve(useCase: OccurrenceDeclaration, row: AuthoredRecord): OccurrenceResolution;
}

export function records(value: unknown): AuthoredRecord[];
export function scenarioRows(useCase: AuthoredRecord): Array<{ field: ScenarioField; index: number; row: AuthoredRecord }>;
export function createOccurrenceResolver(declarations: OccurrenceDeclaration[]): OccurrenceResolver;
export function documentOccurrenceDeclarations(documents: Array<{ relFile: string; data: unknown }>): OccurrenceDeclaration[];
export function occurrenceConformance(documents: Array<{ relFile: string; data: unknown }>): {
  errors: string[];
  ownsReference(file: string, path: Array<string | number>): boolean;
};

interface ActivityLocation {
  process: string;
  activity: string;
}

interface OccurrenceTarget extends ActivityLocation {
  step: string | null;
  position: number;
}

type Disposition = 'zero' | 'one' | 'several' | 'standalone';

export interface ActivityOccurrenceInventory {
  counts: Record<Disposition, number>;
  rows: Array<{
    id: string;
    file: string;
    use_case: string;
    flow: ScenarioField;
    position: number;
    step: number | null;
    operation: string | null;
    disposition: Disposition;
    matches: number;
    targets: OccurrenceTarget[];
    entry_operation_hints: ActivityLocation[];
    reasons: string[];
  }>;
}

export function occurrenceCandidates(
  declarations: OccurrenceDeclaration[], resolver?: OccurrenceResolver,
): ActivityOccurrenceInventory;
