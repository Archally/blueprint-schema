import assert from 'node:assert/strict';
import test from 'node:test';
import { userStoryUseCaseBacklinks, userStoryUseCaseBackReference } from './user-story-use-case-back-reference.mjs';

const story = { id: 'story-internal', displayId: 'orders.US001', type: 'UserStory' };
const useCase = { id: 'use-case-internal', displayId: 'orders.UC001', type: 'UseCase' };
const otherUseCase = { id: 'other-internal', displayId: 'orders.UC002', type: 'UseCase' };
const entities = [story, useCase, otherUseCase];
const backlink = { type: 'user_story_use_case', source_entity_id: story.id, target_entity_id: useCase.id };
const canonical = { type: 'use_case_user_story', source_entity_id: useCase.id, target_entity_id: story.id };

test('the directional backlink shares exactly which link the canonical declaration carries', () => {
  const clean = { entities, relations: [backlink, canonical] };
  assert.deepEqual(userStoryUseCaseBacklinks(clean, story), [{ useCase: useCase.id, carried: true }]);
  assert.match(userStoryUseCaseBackReference(clean, story).context.cases[0], /already lists this story/);

  const fault = { entities, relations: [backlink, { ...canonical, source_entity_id: otherUseCase.id }] };
  assert.deepEqual(userStoryUseCaseBacklinks(fault, story), [{ useCase: useCase.id, carried: false }]);
  assert.match(userStoryUseCaseBackReference(fault, story).context.cases[0], /does NOT list this story/);
});

test('a forward declaration by itself creates no backlink finding', () => {
  const model = { entities, relations: [canonical] };
  assert.deepEqual(userStoryUseCaseBacklinks(model, story), []);
  assert.deepEqual(userStoryUseCaseBackReference(model, story), { ok: true });
});
