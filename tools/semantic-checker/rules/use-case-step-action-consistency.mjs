import { createOccurrenceResolver, occurrenceCandidates, records, scenarioRows } from '../validator/core/activity-occurrences.mjs';

const models = new WeakMap();

function modelOccurrences(model) {
  const cached = models.get(model);
  if (cached) return cached;
  const declarations = (model.entities ?? []).flatMap(entity => {
    if (typeof entity.displayId !== 'string' || entity.type === 'Missing') return [];
    const file = entity.fileOrigin?.replaceAll('\\', '/');
    const data = entity.data ?? {};
    const scope = data._occurrence_scope ?? data._scope ?? (file?.includes('/') ? file.split('/')[0] : data.scope);
    return [{ handle: entity.id, id: entity.displayId, kind: entity.type, file, scope, key: data._operation_key, data }];
  });
  const result = {
    declarations,
    byHandle: new Map(declarations.map(entry => [entry.handle, entry])),
    resolver: createOccurrenceResolver(declarations),
  };
  models.set(model, result);
  return result;
}

export function activityOccurrenceCandidates(model) {
  const { declarations, resolver } = modelOccurrences(model);
  return occurrenceCandidates(declarations, resolver);
}

function scenarioDisagreements(model, subject, kind) {
  const { byHandle, resolver } = modelOccurrences(model);
  const useCase = byHandle.get(subject.id);
  if (!useCase) return [];
  const disagreements = [];
  for (const { field, row, index } of scenarioRows(useCase.data)) {
    const prefix = [field, index];
    const nested = field !== 'main_scenario' && Array.isArray(row.steps);
    const occurrences = nested
      ? row.steps.flatMap((step, position) => records([step]).map(record => ({
        row: record, path: [...prefix, 'steps', position], label: `${field}[${index + 1}].steps[${position + 1}]`,
      })))
      : [{ row, path: prefix, label: `${field}[${index + 1}]` }];
    for (const occurrence of occurrences) {
      const result = resolver.resolve(useCase, occurrence.row);
      if (result.status !== 'standalone') continue;
      const disagreement = result.facts[kind];
      if (!disagreement) continue;
      const step = field === 'main_scenario' ? String(row.step ?? '?') : `${occurrence.label} (anchor ${row.step ?? '?'})`;
      disagreements.push({ field, index, path: occurrence.path, step, ...disagreement });
    }
  }
  return disagreements;
}

function firstDisagreement(disagreements) {
  if (disagreements.length === 0) return { ok: true };
  const [{ field, index, path, ...context }] = disagreements;
  return { ok: false, context };
}

export function useCaseStepActionOperationDisagrees(model, subject) {
  return firstDisagreement(scenarioDisagreements(model, subject, 'operationDisagreement'));
}

export function useCaseStepActionScreenMismatches(model, subject) {
  return scenarioDisagreements(model, subject, 'screenDisagreement');
}

export function useCaseStepActionScreenDisagrees(model, subject) {
  return firstDisagreement(useCaseStepActionScreenMismatches(model, subject));
}

export function activityStepActionDisagrees(model, subject) {
  const { byHandle, resolver } = modelOccurrences(model);
  const process = byHandle.get(subject.id);
  if (!process) return { ok: true };
  const disagreements = [];
  for (const activity of records(process.data.activities)) {
    records(activity.steps).forEach((step, index) => {
      const { operationDisagreement, screenDisagreement } = resolver.facts(step, process, 'operation_ref');
      const place = `${activity.id} / ${step.id ?? `step ${index + 1}`}`;
      if (operationDisagreement) {
        const { action, step_operation, action_operations } = operationDisagreement;
        disagreements.push(`${place} names action ${action} and operation ${step_operation}, but the action triggers ${action_operations}.`);
      }
      if (screenDisagreement) {
        const { action, action_screen, step_screen } = screenDisagreement;
        disagreements.push(`${place} names action ${action} and screen ${step_screen}, but the action is on ${action_screen}.`);
      }
    });
  }
  return disagreements.length ? { ok: false, context: { disagreements: disagreements.join(' ') } } : { ok: true };
}

export function navViaActionScreenDisagrees(model, subject) {
  const { byHandle, resolver } = modelOccurrences(model);
  const navigation = byHandle.get(subject.id);
  if (!navigation) return { ok: true };
  const { via_action, from } = navigation.data;
  const { screenDisagreement } = resolver.facts({ ui_action: via_action, screen: from }, navigation);
  if (!screenDisagreement) return { ok: true };
  const { action, action_screen, step_screen } = screenDisagreement;
  return { ok: false, context: { action, action_screen, from: step_screen } };
}
