import assert from 'node:assert/strict';
import test from 'node:test';
import { unbackedActivityUseCases } from './activity-use-case-process-unlisted.mjs';
import { useCaseStepActionScreenMismatches } from './use-case-step-action-consistency.mjs';

const entity = (type, id, data = {}) => ({ id, displayId: `orders.${id}`, type, fileOrigin: 'orders/story.yaml', data });
const action = entity('UIAction', 'UAC001', { screen: 'SCR001' });
const screen = entity('Screen', 'SCR001');
const otherScreen = entity('Screen', 'SCR002');

test('compare action and independently resolved screens at the exact scenario occurrence', () => {
  const check = (ref) => {
    const subject = entity('UseCase', 'UC001', {
      main_scenario: [{ step: 7, screen: ref, ui_action: 'UAC001' }],
    });
    return useCaseStepActionScreenMismatches({ entities: [subject, action, screen, otherScreen] }, subject);
  };
  assert.deepEqual(check('orders.SCR001'), []);
  assert.deepEqual(check('SCR404'), []);
  assert.deepEqual(check('SCR002'), [{
    field: 'main_scenario', index: 0, path: ['main_scenario', 0], step: '7',
    action: 'orders.UAC001', action_screen: 'orders.SCR001', step_screen: 'orders.SCR002',
  }]);
});

test('compare the complete resolved placements with the use case process edges', () => {
  const process = entity('Process', 'PRC001', { _ends: [], activities: [{ id: 'PA001' }] });
  const useCase = entity('UseCase', 'UC001');
  const otherProcess = entity('Process', 'PRC002', { _ends: [] });
  const places = { type: 'activity_use_case', source_entity_id: process.id, target_entity_id: useCase.id, data: { activity: 'PA001' } };
  const names = { type: 'use_case_process', source_entity_id: useCase.id, target_entity_id: process.id };
  const entities = [process, useCase, otherProcess];
  assert.deepEqual(unbackedActivityUseCases({ entities, relations: [places, names] }, process), []);
  assert.deepEqual(unbackedActivityUseCases({ entities, relations: [places, { ...names, target_entity_id: otherProcess.id }] }, process), [{
    activity: 'PA001', useCase: useCase.id,
  }]);
  assert.deepEqual(unbackedActivityUseCases({ entities: [process], relations: [places] }, process), []);
});
