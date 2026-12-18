import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decisionOptionWithoutProsCons } from './decision-option-without-pros-cons.mjs';

for (const retirement of [
  { status: 'deprecated' },
  { status: 'superseded' },
]) {
  test(`does not read rationale for ${JSON.stringify(retirement)}`, () => {
    const decision = {
      ...retirement,
      get rationale() {
        throw new Error('Retired rationale must not be examined');
      },
    };
    assert.deepEqual(decisionOptionWithoutProsCons({}, { data: decision }), { ok: true });
  });
}

test('reports malformed option values without crashing or inventing names', () => {
  const subject = {
    data: {
      id: 'example.DC001',
      name: 'Choose a module',
      rationale: { options: [null, 1, { name: ' ' }] },
    },
  };
  const result = decisionOptionWithoutProsCons({}, subject);
  assert.equal(result.ok, false);
  assert.equal(result.context.incomplete_options, 'A (unnamed option), B (unnamed option), C (unnamed option)');
});

for (const form of ['supersedes', 'superseded_by']) {
  test(`only an accepted successor takes effect for links.${form}`, () => {
    const older = {
      id: 'older', type: 'Decision',
      data: { id: 'DC001', status: 'landed', rationale: { options: ['Legacy'] },
        ...(form === 'superseded_by' ? { links: { superseded_by: ['DC002'] } } : {}) },
    };
    const newer = {
      id: 'newer', type: 'Decision',
      data: { id: 'DC002', status: 'accepted',
        ...(form === 'supersedes' ? { links: { supersedes: ['DC001'] } } : {}) },
    };
    // The builder normalizes either spelling into exactly this edge.
    const build = (successor) => ({
      entities: [older, successor],
      relations: [{ type: 'decision_supersedes', source: 'newer', target: 'older' }],
    });
    assert.equal(decisionOptionWithoutProsCons(build(newer), older).ok, true);
    for (const status of ['rejected', 'proposed', 'deprecated', undefined]) {
      const inactive = { ...newer, data: { ...newer.data, status } };
      assert.equal(decisionOptionWithoutProsCons(build(inactive), older).ok, false, status);
    }
    const landed = { ...newer, data: { ...newer.data, status: 'landed' } };
    assert.equal(decisionOptionWithoutProsCons(build(landed), older).ok, true);
    assert.equal(decisionOptionWithoutProsCons({ entities: [older], relations: [] }, older).ok, false);
  });
}

test('a decision that replaces another is still examined', () => {
  const model = { relations: [{ type: 'decision_supersedes', source: 'newer', target: 'older' }] };
  const result = decisionOptionWithoutProsCons(model, { id: 'newer', data: { id: 'example.DC002', rationale: { options: ['Legacy'] } } });
  assert.equal(result.ok, false);
});
