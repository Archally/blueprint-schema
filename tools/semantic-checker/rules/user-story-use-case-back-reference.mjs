/**
 * The link between a use case and the user stories that realise it, written from both ends.
 *
 * `use_case.user_stories[]` is where the link is stated. `user_story.use_case` says the same thing
 * from the other end and is soft-deprecated: one relationship written twice is two statements that
 * can disagree, and a neighbour query then answers differently depending on which end it starts
 * from.
 *
 * The two ends are read as RELATIONS rather than as raw fields, so a namespaced reference
 * (`customers.UC001`) and a bare one (`UC001`) are compared after the model builder has resolved
 * both to the same entity - comparing the strings would report a disagreement between two
 * spellings of one id.
 *
 * A back-pointer the use case already carries can simply be deleted; one it does not carry is the
 * only statement of that link, so the use case has to gain it first. The finding says which, per
 * use case, because the two need opposite edits.
 */

const BACK_POINTER = 'user_story_use_case';
const CANONICAL = 'use_case_user_story';

const indexes = new WeakMap();

function index(model) {
  let built = indexes.get(model);
  if (built) return built;

  const canonicalByStory = new Map();
  const backlinksByStory = new Map();
  for (const relation of model.relations ?? []) {
    const source = relation.source ?? relation.source_entity_id;
    const target = relation.target ?? relation.target_entity_id;
    if (relation.type === CANONICAL) {
      const current = canonicalByStory.get(target) ?? new Set();
      current.add(source);
      canonicalByStory.set(target, current);
    }
    if (relation.type === BACK_POINTER) {
      const current = backlinksByStory.get(source) ?? [];
      current.push(target);
      backlinksByStory.set(source, current);
    }
  }
  built = { canonicalByStory, backlinksByStory, byId: new Map(model.entities.map((entity) => [entity.id, entity])) };
  indexes.set(model, built);
  return built;
}

/** Directional link evidence keyed by resolved entity id. */
export function userStoryUseCaseBacklinks(model, story) {
  const { canonicalByStory, backlinksByStory } = index(model);
  const canonical = canonicalByStory.get(story.id);
  return (backlinksByStory.get(story.id) ?? []).map((useCase) => ({
    useCase, carried: canonical?.has(useCase) ?? false,
  }));
}

/** @type {import('@archally/semantic-checker').CustomRuleFunction} */
export function userStoryUseCaseBackReference(model, subject) {
  if (!subject || typeof subject.id !== 'string') return { ok: true };
  const links = userStoryUseCaseBacklinks(model, subject);
  if (links.length === 0) return { ok: true };
  const { byId } = index(model);
  const cases = links.map(({ useCase, carried }) => {
    const label = byId.get(useCase)?.displayId ?? useCase;
    return carried
      ? `${label} - already lists this story, so the back-pointer can go`
      : `${label} - does NOT list this story, so add it to \`user_stories[]\` first`;
  });
  return { ok: false, context: { count: String(cases.length), cases } };
}
