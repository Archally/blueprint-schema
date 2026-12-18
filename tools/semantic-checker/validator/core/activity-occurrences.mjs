/** Resolve authored process occurrences without a model builder or a semantic checker. */
import { indexDeclarations, resolveReference } from './ref-resolve.mjs';
import { indexOperationKeys, isDomainKeyRef, sourceScope } from './operation-keys.mjs';
const PROCESS = /^([a-z][a-z0-9-]*\.)?PRC\d{3}$/;
const ACTIVITY = /^([a-z][a-z0-9-]*\.)?PA\d{3}$/;
const PAS = /^PAS\d{3,}$/;
const ROW_FIELDS = ['main_scenario', 'alternative_flows', 'extensions'];
const FACT_FIELDS = ['operation', 'screen', 'ui_action'];
const ACTIVITY_FACT_KINDS = { operation_ref: 'Operation', screen: 'Screen', ui_action: 'UIAction' };

const isRecord = value => value && typeof value === 'object' && !Array.isArray(value);
const entries = value => Array.isArray(value)
  ? value.flatMap((item, index) => isRecord(item) ? [[index, item]] : [])
  : [];
export const records = value => entries(value).map(([, item]) => item);
const folder = file => file?.includes('/') ? file.split('/')[0] : undefined;
const compare = (left, right) => left < right ? -1 : left > right ? 1 : 0;

export function scenarioRows(useCase) {
  return ROW_FIELDS.flatMap(field => entries(useCase[field]).map(([index, row]) => ({ field, index, row })));
}

function declarationIndex(declarations) {
  const aliases = [];
  declarations.forEach(({ id, file, scope }, index) => {
    if (typeof id !== 'string') return;
    const handle = String(index);
    const add = (name, containment) => aliases.push({ id: name, handle, containment });
    add(id, 'declared');

    // Publish aliases when indexing declarations. The reference lookup itself uses the shared
    // exact resolver and states the containing file or scope of a bare reference.
    const qualified = /^([a-z][a-z0-9-]*)\.([A-Z]+\d+)$/.exec(id);
    if (qualified) {
      add(qualified[2], `scope:${qualified[1]}`);
    } else {
      if (file) add(id, `file:${file}`);
      if (scope) {
        add(id, `scope:${scope}`);
        add(`${scope}.${id}`, 'alias');
      }
    }
  });
  return { declarations, index: indexDeclarations(aliases) };
}

function resolveDeclaration(table, reference, source) {
  if (typeof reference !== 'string') return { status: 'missing' };
  const spaces = [];
  if (!/[.:]/.test(reference)) {
    if (source.file) spaces.push(`file:${source.file}`);
    if (source.scope) spaces.push(`scope:${source.scope}`);
  }
  return resolveInSpaces(table, reference, [...spaces, 'declared', 'alias']);
}

function resolveInSpaces(table, reference, spaces) {
  for (const space of spaces) {
    const result = resolveReference(table.index, reference, space);
    if (result.status === 'ambiguous') return { status: 'ambiguous' };
    if (result.status === 'resolved') return { status: 'resolved', declaration: table.declarations[Number(result.handle)] };
  }
  return { status: 'missing' };
}

function resolveActivity(process, reference) {
  const activities = records(process.data.activities);
  const aliases = declarationIndex(activities.map(data => ({ id: data.id, scope: process.scope, data })));
  return resolveDeclaration(aliases, reference, { scope: process.scope });
}

function label(declaration) {
  return declaration.id;
}

export function createOccurrenceResolver(declarations) {
  const indexes = new Map();
  for (const kind of ['Process', 'Operation', 'Screen', 'UIAction']) {
    indexes.set(kind, declarationIndex(declarations.filter(declaration => declaration.kind === kind)));
  }
  const { effective: operationKeys } = indexOperationKeys(indexes.get('Operation').declarations.map(
    declaration => ({ file: declaration.file, scope: declaration.scope, key: declaration.key, declaration }),
  ));

  function lookup(kind, reference, source) {
    if (kind === 'Operation' && typeof reference === 'string' && isDomainKeyRef(reference)) {
      const candidates = operationKeys.get(reference);
      if (!candidates) return { status: 'missing' };
      if (candidates.length > 1) return { status: 'ambiguous' };
      return { status: 'resolved', declaration: candidates[0] };
    }
    return resolveDeclaration(indexes.get(kind), reference, source);
  }

  // Existing activity placement reads processes[] by exact declared ID.
  function lookupListedProcess(ref) {
    return resolveInSpaces(indexes.get('Process'), ref, ['declared']);
  }

  function listedProcesses(useCase) {
    const refs = useCase.data.processes ?? useCase.data.stories;
    return new Set((Array.isArray(refs) ? refs : []).flatMap(ref => {
      const result = lookupListedProcess(ref);
      return result.declaration ? [result.declaration] : [];
    }));
  }

  function facts(row, source, operationField = 'operation') {
    const operation = lookup('Operation', row[operationField], source).declaration;
    const action = lookup('UIAction', row.ui_action, source).declaration;
    const screen = lookup('Screen', row.screen, source).declaration;
    const actionScreen = action && lookup('Screen', action.data.screen, action).declaration;
    const triggers = Array.isArray(action?.data.triggers_operations) ? action.data.triggers_operations : [];
    const triggered = new Set(triggers.flatMap(ref => {
      const target = lookup('Operation', ref, action).declaration;
      return target ? [target] : [];
    }));
    return {
      operation,
      action,
      screen: row.screen === undefined ? actionScreen : screen,
      screenSource: row.screen !== undefined ? 'step' : actionScreen ? 'action' : undefined,
      operationDisagreement: action && operation && !triggered.has(operation) ? {
        action: label(action), step_operation: label(operation),
        action_operations: [...triggered].map(label).join(', ') || '(none)',
      } : undefined,
      screenDisagreement: screen && actionScreen && screen !== actionScreen ? {
        action: label(action), action_screen: label(actionScreen), step_screen: label(screen),
      } : undefined,
    };
  }

  function resolve(useCase, row) {
    if (!Object.hasOwn(row, 'activity_step_ref')) return { status: 'standalone', row, facts: facts(row, useCase) };
    const ref = row.activity_step_ref;
    if (!isRecord(ref) || !PROCESS.test(ref.process) || !ACTIVITY.test(ref.activity)
      || !PAS.test(ref.step) || Object.keys(ref).length !== 3) {
      return { status: 'invalid-tuple', message: 'Supply a process, activity and local PAS step ID.' };
    }
    const localFields = FACT_FIELDS.filter(field => Object.hasOwn(row, field));
    if (localFields.length) {
      return { status: 'linked-local-facts', message: `Remove local ${localFields.join(', ')} from the linked row. Its occurrence supplies those facts.` };
    }
    const process = lookup('Process', ref.process, useCase);
    if (!process.declaration) return { status: `${process.status}-process`, message: `Process '${ref.process}' must resolve to one declared process.` };
    const owner = process.declaration;
    if (!listedProcesses(useCase).has(owner)) {
      return { status: 'unlisted-process', message: `List process '${owner.id}' in this use case's processes before linking to it.` };
    }
    const activityMatch = resolveActivity(owner, ref.activity);
    if (activityMatch.status !== 'resolved') {
      return { status: 'activity-ownership', message: `Process '${owner.id}' must own exactly one activity addressed by '${ref.activity}'.` };
    }
    const activity = activityMatch.declaration.data;
    const steps = records(activity.steps).filter(step => step.id === ref.step);
    if (steps.length !== 1) {
      return { status: steps.length ? 'duplicate-step' : 'missing-step', message: `Activity '${activity.id}' in process '${owner.id}' must declare exactly one step '${ref.step}'.` };
    }
    const [step] = steps;
    const effective = facts(step, owner, 'operation_ref');
    const invalid = [
      !effective.operation && 'operation_ref',
      step.screen !== undefined && !effective.screen && 'screen',
      step.ui_action !== undefined && !effective.action && 'ui_action',
    ].filter(Boolean);
    if (invalid.length) {
      return {
        status: 'invalid-source-facts',
        message: `Resolve ${invalid.join(', ')} on ${owner.id} / ${activity.id} / ${step.id} before linking to it.`,
      };
    }
    return { status: 'resolved', row, process: owner, activity, step, facts: effective };
  }

  return { lookup, lookupListedProcess, listedProcesses, facts, resolve };
}

export function documentOccurrenceDeclarations(documents) {
  const declarations = [];
  for (const { relFile: file, data } of documents) {
    if (!isRecord(data)) continue;
    const scope = data.scope ?? folder(file);
    const processField = data.processes === undefined ? 'stories' : 'processes';
    for (const [kind, field] of [['Process', processField], ['UseCase', 'use_cases'], ['Screen', 'screens'], ['UIAction', 'actions']]) {
      for (const [index, item] of entries(data[field])) {
        if (typeof item.id === 'string') declarations.push({ kind, id: item.id, file, scope, data: item, path: [field, index] });
      }
    }
    const operationScope = sourceScope(file, data.scope).referenceScope;
    for (const [key, item] of Object.entries(data.operations ?? {})) {
      if (!isRecord(item)) continue;
      const operationKey = Array.isArray(data.operations) ? undefined : key;
      const id = item.id ?? operationKey;
      if (typeof id === 'string') declarations.push({
        kind: 'Operation', id, file, scope: operationScope, key: operationKey, data: item,
      });
    }
  }
  return declarations;
}

export function occurrenceConformance(documents) {
  const declarations = documentOccurrenceDeclarations(documents);
  const resolver = createOccurrenceResolver(declarations);
  const errors = [];
  const ownedReferences = new Set();
  const referenceKey = (file, path) => JSON.stringify([file, ...path]);
  function ownFacts(source, row, path, kinds, { requireTargets = false } = {}) {
    for (const [field, kind] of Object.entries(kinds)) {
      const values = Array.isArray(row[field]) ? row[field] : [row[field]];
      values.forEach((value, index) => {
        if (typeof value !== 'string') return;
        const result = resolver.lookup(kind, value, source);
        if (result.status !== 'resolved' && !requireTargets) return;
        const fieldPath = Array.isArray(row[field]) ? [...path, field, index] : [...path, field];
        ownedReferences.add(referenceKey(source.file, fieldPath));
        if (result.status !== 'resolved') {
          errors.push(`${source.file}: ${source.id} ${fieldPath.join('.')} [${result.status}-activity-fact]: '${value}' must name exactly one ${kind}.`);
        }
      });
    }
  }
  for (const source of declarations) {
    if (source.kind === 'UIAction') {
      ownFacts(source, source.data, source.path, { screen: 'Screen', triggers_operations: 'Operation' });
    }
    if (source.kind === 'Process') {
      for (const [index, activity] of entries(source.data.activities)) {
        const path = [...source.path, 'activities', index];
        const ids = new Set();
        for (const [position, step] of entries(activity.steps)) {
          const stepPath = [...path, 'steps', position];
          const hasLocalId = typeof step.id === 'string' && PAS.test(step.id);
          ownFacts(source, step, stepPath, ACTIVITY_FACT_KINDS, {
            requireTargets: hasLocalId || step.screen !== undefined || step.ui_action !== undefined,
          });
          if (!hasLocalId) continue;
          if (ids.has(step.id)) {
            errors.push(`${source.file}: ${source.id} / ${activity.id} declares duplicate local step '${step.id}' at ${stepPath.join('.')}. Give each occurrence its own ID.`);
          }
          ids.add(step.id);
        }
      }
    }
    if (source.kind !== 'UseCase') continue;
    for (const { row, field, index } of scenarioRows(source.data)) {
      const path = [...source.path, field, index];
      if (!Object.hasOwn(row, 'activity_step_ref')) {
        ownFacts(source, row, path, { operation: 'Operation', screen: 'Screen', ui_action: 'UIAction' });
        continue;
      }
      for (const member of ['process', 'activity', 'step']) {
        ownedReferences.add(referenceKey(source.file, [...path, 'activity_step_ref', member]));
      }
      const result = resolver.resolve(source, row);
      // Bad source facts are already reported once on the defining activity row.
      if (result.status === 'invalid-source-facts') continue;
      if (result.message) errors.push(`${source.file}: ${source.id} ${field}[${index}] (step ${row.step ?? '?'}) [${result.status}]: ${result.message}`);
    }
  }
  return { errors, ownsReference: (file, path) => ownedReferences.has(referenceKey(file, path)) };
}

/** A deterministic inventory of unlinked rows. Positions are one-based; step is the authored anchor. */
export function occurrenceCandidates(declarations, resolver = createOccurrenceResolver(declarations)) {
  const useCases = declarations.filter(entry => entry.kind === 'UseCase')
    .sort((left, right) => compare(left.file ?? '', right.file ?? '') || compare(left.id, right.id));
  const counts = { zero: 0, one: 0, several: 0, standalone: 0 };
  const rows = [];
  for (const useCase of useCases) {
    const processes = [...resolver.listedProcesses(useCase)]
      .sort((left, right) => compare(left.id, right.id) || compare(left.file ?? '', right.file ?? ''));
    for (const { row, field, index } of scenarioRows(useCase.data)) {
      if (Object.hasOwn(row, 'activity_step_ref')) continue;
      if (!row.operation && !row.screen && !row.ui_action) continue;
      const facts = resolver.facts(row, useCase);
      const operation = facts.operation;
      const targets = [];
      const entry_operation_hints = [];
      const reasons = new Set();
      if (row.link_provenance && Object.keys(row.link_provenance).length) reasons.add('authored-evidence');
      if (!row.operation) reasons.add('ui-only');
      const listed = useCase.data.processes ?? useCase.data.stories;
      if (!Array.isArray(listed) || !listed.length) reasons.add('no-process');
      else if (listed.some(ref => resolver.lookupListedProcess(ref).status !== 'resolved')) reasons.add('unresolved-process');
      if (row.operation && !operation) reasons.add('unresolved-operation');
      if (operation) {
        for (const process of processes) {
          for (const activity of records(process.data.activities)) {
            const steps = entries(activity.steps);
            const matches = [];
            for (const [position, step] of steps) {
              if (resolver.lookup('Operation', step.operation_ref, process).declaration !== operation) continue;
              const stepId = typeof step.id === 'string' && PAS.test(step.id) ? step.id : null;
              matches.push({ process: process.id, activity: activity.id, step: stepId, position: position + 1 });
              const target = resolver.facts(step, process, 'operation_ref');
              if (facts.screen && target.screen && facts.screen !== target.screen) reasons.add('screen-conflict');
              if (facts.action && target.action && facts.action !== target.action) reasons.add('ui-action-conflict');
              if (stepId && steps.some(([other, row]) => other !== position && row.id === stepId)) {
                reasons.add('duplicate-local-step-id');
              }
            }
            targets.push(...matches);
            if (!matches.length && resolver.lookup('Operation', activity.entry_operation, process).declaration === operation) {
              entry_operation_hints.push({ process: process.id, activity: activity.id });
            }
          }
        }
      }
      const standalone = reasons.has('ui-only') || reasons.has('no-process');
      const disposition = standalone ? 'standalone' : targets.length === 0 ? 'zero' : targets.length === 1 ? 'one' : 'several';
      if (targets.some(target => target.step === null)) reasons.add('local-step-id-required');
      if (disposition === 'zero' && entry_operation_hints.length) reasons.add('entry-operation-only');
      if (disposition === 'zero' && !entry_operation_hints.length) reasons.add('no-explicit-occurrence');
      if (disposition === 'several') reasons.add('multiple-occurrences');
      if (disposition === 'one') reasons.add('review-required');
      counts[disposition]++;
      rows.push({
        id: JSON.stringify([useCase.file ?? '', useCase.id, field, row.id ?? index + 1]),
        file: useCase.file ?? '', use_case: useCase.id, flow: field, position: index + 1, step: row.step ?? null,
        operation: row.operation ?? null, disposition, matches: targets.length, targets, entry_operation_hints, reasons: [...reasons],
      });
    }
  }
  return { counts, rows };
}
