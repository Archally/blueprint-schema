import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadRules, loadExtensions, runChecker } from '@archally/semantic-checker';

const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id.startsWith('feature-user-stories-'));

const extensions = await loadExtensions(rules);
const story = { id: 'capture-story', type: 'UserStory', displayId: 'shop.US101', data: { id: 'shop.US101', goal: 'Capture an order' } };
const otherStory = { id: 'amend-story', type: 'UserStory', displayId: 'shop.US102', data: { id: 'shop.US102', goal: 'Amend an order' } };
const operation = { id: 'capture-operation', type: 'Operation', data: { id: 'shop.CMD101', name: 'Capture order' } };
function owner(data = {}) {
  return { id: 'capture-feature', type: 'Capability', data: { id: 'shop.CAP101', name: 'Order capture', kind: 'feature', ...data } };
}
function otherOwner(data = {}) {
  return { id: 'amend-feature', type: 'Capability', data: { id: 'shop.CAP102', name: 'Order amendment', kind: 'feature', ...data } };
}
const relation = (source, type, target) => ({ id: `${source.id}--${type}--${target.id}`, source: source.id, type, target: target.id });
function check(entities, relations = []) {
  return runChecker({ entities, relations }, rules, {}, extensions);
}


test('materialized membership completes an explicit list before comparing with all operations', () => {
  const feature = owner({ user_stories: [] });
  assert.deepEqual(check([feature, story, operation], [
    relation(feature, 'feature_user_story', story),
    relation(feature, 'feature_user_story', story),
    relation(story, 'user_story_operation', operation),
    relation(feature, 'capability_operation', operation),
  ]), []);
});

test('materialized-only membership warns when no operation supports it', () => {
  const feature = owner();
  const issues = check([feature, story], [relation(feature, 'feature_user_story', story)]);
  assert.deepEqual(issues.map(issue => issue.severity), ['warn']);
  assert.match(issues[0].message, /stated or materialized only: shop.US101/);
});

test('materialized membership never creates a second explicit owner', () => {
  const first = owner({ user_stories: [story.data.id] });
  const second = otherOwner();
  const wrongKind = { ...otherStory, type: 'Concept' };
  const issues = check([first, second, story, wrongKind, operation], [
    relation(second, 'feature_user_story', story),
    relation(second, 'feature_user_story', wrongKind),
    relation(story, 'user_story_operation', operation),
    relation(first, 'capability_operation', operation),
    relation(second, 'capability_operation', operation),
  ]);
  assert.deepEqual(issues, []);
});

test('the comparison retains operation candidates even when they cannot materialize', () => {
  const first = owner({ user_stories: [story.data.id] });
  const second = otherOwner();
  const issues = check([first, second, story, otherStory, operation], [
    relation(second, 'feature_user_story', otherStory),
    relation(story, 'user_story_operation', operation),
    relation(first, 'capability_operation', operation),
    relation(second, 'capability_operation', operation),
  ]);
  assert.deepEqual(issues.map(issue => issue.severity), ['warn']);
  assert.match(issues[0].message, /operation-derived only: shop.US101/);
});
