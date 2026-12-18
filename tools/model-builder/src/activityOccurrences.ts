import {
  createOccurrenceResolver,
  scenarioRows,
  type AuthoredRecord,
  type OccurrenceDeclaration,
  type OccurrenceFacts,
  type OccurrenceResolution,
  type ScenarioField,
} from '../../validator/src/core/activity-occurrences.mjs';
import type { Entity, ParsedBlueprintDocument } from './model/types.js';
import { sourceScope } from './sourceScope.js';

export { scenarioRows };

export interface ActivityStepSource {
  activity: string;
  raw: AuthoredRecord;
}

export interface ActivityOccurrenceWitness extends ActivityStepSource {
  process: string;
  processEntityId: string;
  file?: string;
  step?: string;
}

export interface ResolvedStepFact {
  ref: string;
  entityId: string;
}

export interface EffectiveStepFacts {
  operation?: ResolvedStepFact;
  screen?: ResolvedStepFact;
  uiAction?: ResolvedStepFact;
  screenSource?: 'step' | 'action';
}

export interface ScenarioWitness {
  field: ScenarioField;
  index: number;
  id?: string;
}

export interface ProjectedScenarioStep {
  witness: ScenarioWitness;
  raw: AuthoredRecord;
  effective: EffectiveStepFacts;
  sourceOccurrence?: ActivityOccurrenceWitness;
  diagnostic?: Exclude<OccurrenceResolution, { status: 'resolved' | 'standalone' }>;
}

const DECLARATION_KINDS = new Set<string>(['Process', 'UseCase', 'Operation', 'Screen', 'UIAction']);

function declarationKind(type: string): type is OccurrenceDeclaration['kind'] {
  return DECLARATION_KINDS.has(type);
}

/** Preserve a YAML scope that differs from the graph adapter's ordinary file-based scope. */
export function retainOccurrenceScope(entities: Entity[], document: ParsedBlueprintDocument): Entity[] {
  const { declaredScope, folder } = sourceScope(document.filePath, document.data?.scope);
  if (!declaredScope || declaredScope === folder) return entities;
  for (const entity of entities) {
    if (!declarationKind(entity.type) && entity.type !== 'UINavigation') continue;
    entity.data = { ...entity.data, _occurrence_scope: declaredScope };
  }
  return entities;
}

interface GraphDeclaration extends OccurrenceDeclaration {
  handle: string;
}

export function graphOccurrences(entities: Entity[]) {
  const declarations = entities.flatMap((entity): GraphDeclaration[] => {
    if (!declarationKind(entity.type)) return [];
    const file = entity.fileOrigin?.replaceAll('\\', '/');
    const data = entity.data ?? {};
    const scope = sourceScope(file, data._occurrence_scope ?? data._scope).referenceScope ?? data.scope;
    return [{
      handle: entity.id,
      kind: entity.type,
      id: entity.displayId,
      file,
      scope: typeof scope === 'string' ? scope : undefined,
      key: typeof data._operation_key === 'string' ? data._operation_key : undefined,
      data,
    }];
  });
  const handles = new Map<OccurrenceDeclaration, string>(declarations.map(entry => [entry, entry.handle]));
  return {
    resolver: createOccurrenceResolver(declarations),
    byHandle: new Map(declarations.map(entry => [entry.handle, entry])),
    handle: (declaration: OccurrenceDeclaration) => handles.get(declaration),
  };
}

export type GraphOccurrences = ReturnType<typeof graphOccurrences>;

export function occurrenceWitness(
  process: Pick<Entity, 'id' | 'displayId' | 'fileOrigin'>,
  source: ActivityStepSource,
): ActivityOccurrenceWitness {
  return {
    ...source,
    process: process.displayId,
    processEntityId: process.id,
    ...(process.fileOrigin ? { file: process.fileOrigin.replaceAll('\\', '/') } : {}),
    ...(typeof source.raw.id === 'string' ? { step: source.raw.id } : {}),
  };
}

export function effectiveStepFacts(
  occurrences: GraphOccurrences, facts: OccurrenceFacts, raw: AuthoredRecord,
  operationField: 'operation' | 'operation_ref',
): EffectiveStepFacts {
  const target = (declaration: OccurrenceDeclaration | undefined, ref: unknown) => {
    if (!declaration) return undefined;
    const entityId = occurrences.handle(declaration);
    if (!entityId) return undefined;
    return { ref: typeof ref === 'string' ? ref : declaration.id, entityId };
  };
  const operation = target(facts.operation, raw[operationField]);
  const uiAction = target(facts.action, raw.ui_action);
  const screen = target(facts.screen, facts.screenSource === 'action' ? facts.action?.data.screen : raw.screen);
  return {
    ...(operation ? { operation } : {}),
    ...(screen ? { screen, screenSource: facts.screenSource } : {}),
    ...(uiAction ? { uiAction } : {}),
  };
}
