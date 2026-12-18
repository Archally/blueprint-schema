import { testOwnedCoverage } from './coverage-evidence.mjs';

export const CLAIM_RELATIONS = Object.freeze({
  user_story_test_case: 'user_story.test_cases',
  screen_validated_by: 'screen.validated_by',
  example_validates: 'operation.examples.test_ref',
});

const claimIndexes = new WeakMap();

/** Classify each distinct reverse pair on the built graph, including unresolved claims for display. */
export function reverseCoverageClaims(model) {
  const cached = claimIndexes.get(model);
  if (cached) return cached;

  const { testsByTarget } = testOwnedCoverage(model);
  const entities = new Map((model.entities ?? []).map((entity) => [entity.id, entity]));
  const seen = new Set();
  const claims = [];
  const unsupportedByRequirement = new Map();
  for (const relation of model.relations ?? []) {
    if (!Object.hasOwn(CLAIM_RELATIONS, relation.type)) continue;
    const field = CLAIM_RELATIONS[relation.type];
    const requirementId = relation.source ?? relation.source_entity_id;
    const testCaseId = relation.target ?? relation.target_entity_id;
    const requirement = entities.get(requirementId);
    if (!requirement || requirement.type === 'Missing' || typeof testCaseId !== 'string') continue;
    const key = JSON.stringify([requirementId, testCaseId, field]);
    if (seen.has(key)) continue;
    seen.add(key);

    const testCase = entities.get(testCaseId);
    const resolved = testCase?.type === 'TestCase';
    const owned = resolved && (testsByTarget.get(requirementId)?.has(testCaseId) ?? false);
    const unsupported = resolved && !owned && requirement.type !== 'UserStory';
    const claim = { requirementId, testCaseId, field, resolved, owned, unsupported };
    claims.push(claim);
    if (unsupported) {
      const findings = unsupportedByRequirement.get(requirementId) ?? [];
      findings.push(`${field} → ${testCase.displayId ?? testCaseId}`);
      unsupportedByRequirement.set(requirementId, findings);
    }
  }
  const index = { claims, unsupportedByRequirement };
  claimIndexes.set(model, index);
  return index;
}

export function coverageClaimedNotOwned(model, subject) {
  const findings = reverseCoverageClaims(model).unsupportedByRequirement.get(subject.id);
  if (!findings) return { ok: true };
  return { ok: false, context: { claims: findings } };
}
