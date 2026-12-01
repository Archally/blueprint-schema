---
name: release-scope
description: Draft evidenced release scope from a git commit range - run the bundled coverage-check, read capability, test and deployment candidates and gaps, write product-language release-note inputs. Not for modeling or validation.
---

# Release scope from a commit range

A release author asks: *what behavior may this range have changed, what may need building, which
tests should I consider?* This skill answers from evidence - changed paths, the `code_refs` a
blueprint model declares, and the model's typed links - and drafts release-note inputs a human
confirms. It is **read-only**: it never edits the model, the code, git state or any published page.

Use it when someone hands you a commit range (two tags, two SHAs, a release branch against the
previous release) and a blueprint model of that code. Do not use it to author or repair a model
(that is modeling work), to validate one (`blueprint-validate`), or to write a changelog from commit
messages alone.

## What the report can and cannot say

- Every candidate is **evidence, not proof**. A file that no `code_ref` names is invisible to the
  model; a broad ref (a whole folder) overstates scope. The report labels both.
- The model is read **as it is now on disk**, dirty files included. It cannot reconstruct entities
  removed since the range, or who owned a file back then. Say which model state you used.
- A build candidate exists only where a changed file is a `code_ref` of an InfraResource that
  declares a non-empty `deployment_unit.unit_id`. No deployment unit means *unknown*, never *none*.
- A test candidate is a modeled TestCase that `validates` a touched operation. Only a TestCase
  `code_ref` with `role: test` names an automated test file. No test command and no passed run is
  ever inferred.

## Inputs - all explicit, none guessed

| Input | What it is | How to confirm it |
|---|---|---|
| `MODEL_DIR` | The model directory, for example `<project>/.blueprint/v2.8` | It holds `blueprint.yaml` |
| `CODE_ROOT` | The **top level** of the git repository the range belongs to | `git -C "$CODE_ROOT" rev-parse --show-toplevel` prints the same path |
| `BASE`, `HEAD` | The two commits whose trees are compared (`BASE..HEAD`) | `git -C "$CODE_ROOT" rev-parse --verify "$BASE^{commit}"`, same for `HEAD` |
| `OUT_DIR` | Where the two report files go | Outside the model directory; ask the user |

Ask for any input you do not have. Never pick the base yourself ("the last tag", "a month ago"):
the base defines the release, and a wrong one produces a confident, wrong scope. `BASE..HEAD` means
the difference between the two endpoint trees, not a merge-base comparison; three-dot ranges are
refused.

## Runtime - bundled with this skill

The tool lives beside this file, in `scripts/coverage-check/`. Set `RUNTIME` to that folder's
absolute path (the directory containing this `SKILL.md`, then `scripts/coverage-check`). It needs
Node.js 20 or later, git, and one npm package, `yaml`.

```bash
node "$RUNTIME/cli.mjs" --help
```

If that fails with `ERR_MODULE_NOT_FOUND` for `yaml`, the package does not resolve from this folder
(Node looks in `node_modules` folders above it, never in the schema root). Two ways to fix it:

```bash
# Offline: copy it from any installed tree that has it, for example the schema root after npm install.
# yaml has no dependencies of its own, so one folder is enough.
mkdir -p "$RUNTIME/node_modules" && cp -R "$SCHEMA_ROOT/node_modules/yaml" "$RUNTIME/node_modules/"

# Online, with the user's consent (it downloads from the npm registry):
npm install --prefix "$RUNTIME"
```

Inside a repository that already depends on `yaml` neither is needed. The files are plain
ES modules; nothing is built. Licence: see `scripts/coverage-check/LICENSE`. Do not edit the
files - they are a verbatim copy of the published tool.

## Procedure

**1. Preflight.** Confirm the four inputs as in the table. Run `git -C "$CODE_ROOT" status --short
-- "$MODEL_DIR"` when the model lives in that repository, and tell the user if model files are
dirty: the report pins them, but the reader should know.

**2. Run, JSON first, then Markdown.**

```bash
node "$RUNTIME/cli.mjs" --model "$MODEL_DIR" --code-root "$CODE_ROOT" \
  --change-scope --range "$BASE..$HEAD" --format json > "$OUT_DIR/release-scope.json"
node "$RUNTIME/cli.mjs" --model "$MODEL_DIR" --code-root "$CODE_ROOT" \
  --change-scope --range "$BASE..$HEAD" --format markdown > "$OUT_DIR/release-scope.md"
```

| Exit | Meaning | What you do |
|---|---|---|
| 0 | Report written; gaps, if any, are advisory | Continue |
| 1 | Only with `--strict`: named gaps exist (`strictFailureReasons` lists them) | Report them; add `--strict` only when the user wants a gate |
| 2 | Usage, range, root or model error (unparseable model YAML included) | Stop. Show stderr. Do not draft from a partial run |

An empty range is a valid, empty report. Suffix matching is off by default; `--allow-suffix` turns
on labeled tail matches, and every such match must be named as weaker evidence in your summary.

**3. Read the JSON.** The Markdown file carries the same JSON at its end; read the JSON file.

| Field | Read it as |
|---|---|
| `changes` | Every changed path with git status; a rename keeps both names, a deletion its old path |
| `matches` | A changed path equal to (or, opted in, a suffix of) an entity's `code_ref`, with the entity's file, YAML location, id and slice |
| `candidates[].category` | `operation`, `capability` (attributed to a touched operation), `contextual-capability` (only through a shared context or domain - broader), `context`, `domain`, `service` (context-derived, not a proven provider), `contract`, `infraresource`, `test` |
| `candidates[].evidence` | The typed edges from the match to the candidate - cite them |
| `deploymentUnits` | Build candidates, grouped by `unitId`, with their `exportedOutputs` |
| `automatedTests` | Test files named by `role: test` refs |
| `gaps[].kind` | See step 5 |
| `provenance` | Resolved SHAs, code root, model hash and dirty files - copy into the summary |

`kind: feature` on a Capability marks a leaf feature; its absence means a capability. Never infer a
feature from a level or carry attribution to a parent.

**4. Write the summary** in this shape, and say at the top that it is a draft for the release author:

```markdown
## Release scope BASE..HEAD - draft for review
Range: <base sha> .. <head sha> · model hash <first 12 chars> · changed paths <n> · matched <n>

| Capability or feature | Evidence (ids) | Build candidates | Test candidates | Strength |
|---|---|---|---|---|

### Release-note inputs (to confirm)
- <Product-language sentence> - supported by <capability id>, <operation id>, <path>

### Gaps and actions
- <gap kind>: <path or id> - <proposed action and who decides>

Evidence: <OUT_DIR>/release-scope.json
```

Rules for the draft:

- Write each item in the product's language - the capability or feature name and what a user of it
  would notice - and cite the ids and paths behind it. One item per capability or feature, not per
  file.
- Strength: **direct** (a `capability` or `operation` candidate), **contextual** (only a
  `contextual-capability`, `context` or `domain`), **weak** (suffix match or a folder-wide ref).
- The tool cannot tell *added*, *fixed* or *removed*. Leave the verb for the author, or take it
  from commit messages (`git -C "$CODE_ROOT" log --format=%s "$BASE..$HEAD"`) and label it as such.
- Keep **candidates** apart from **actual release contents**. Whether a change shipped is the
  author's call, from the release's own record. Invent no feature, test, build or completion.

**5. Turn gaps into actions** - each is something the report could not establish, never a negative:

| Gap kind | It means | Proposed action |
|---|---|---|
| `unmatched-path` | No `code_ref` names this changed path | Author decides: out-of-model file (docs, config) or a model gap to add |
| `missing-capability` | A touched operation has no capability attribution | Model gap: attribute it, or accept it as unmapped |
| `missing-test` | A touched operation has no modeled TestCase | Ask which tests cover it; model gap if any do |
| `no-automated-test-evidence` | A modeled test names no `role: test` file | Find the test file; do not claim it ran |
| `deployment-unknown`, `missing-deployment-unit` | No unit can be derived for the change | Build scope stays unknown; ask the author which units to build |
| `unknown-repository`, `outside-root`, `unresolved-identity` | A ref belongs to another repository, escapes the root, or names an id the model cannot resolve | Report it; resolve the repository mapping or the id before trusting scope |
| `graph-unavailable` | A raw-YAML match the model graph does not carry | Keep it visible as raw evidence |

Model repair is separate work: propose it, do not perform it here.

## Gotchas

- `--code-root` must be the repository's top level, not a subfolder; otherwise exit 2.
- A path outside the code root, or a ref qualified with another repository, never matches the primary
  repository's change, even when the relative path is identical. That is deliberate.
- Do not mix `--json` with `--format markdown`, and do not pass changed paths with `--range`:
  both are exit 2.
- Report files can name internal paths and entity names. Keep them where the user put them; this
  skill never publishes or sends them anywhere.
