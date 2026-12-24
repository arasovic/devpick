# Weekly Discovery PR Review

This file is the review contract for the weekly `automation/weekly-discovery` PR. Reviewers follow these rules.

A reviewer can only veto. A reviewer may change an `approve` decision to `reject`, but never changes `reject` or `defer` to `approve` and never adds a package.

## Timing

Weekly discovery is scheduled for Monday 06:00 UTC and can start hours late. Review the PR after its CI has run.

An unreviewed PR blocks the next weekly discovery run, so every review ends in a merge or a documented blocker.

## Decision rules

Approve a candidate only if all rules hold. If in doubt, reject. A week with zero approvals is a valid result.

1. **Direct choice.** A developer installs the package on purpose to do the category's job. Reject when most downloads are transitive: a popular package depends on it, or a scope sibling or parent package has nearly the same weekly downloads.
2. **Comparable with the current members.** Every generated `<candidate> vs <member>` page must compare alternatives that do the same job at the same layer. Browser client vs server parser, UI component vs headless engine, and form builder vs form-state library are mismatches.
3. **A whole product, not a part.** Reject internal engines, plugins, adapters, validators, utility packages, framework bindings, platform-specific builds of a larger project, and legacy wrappers.
4. **No second approval.** Reject a candidate that an earlier batch deferred or left pending and the evaluator now approves again. Check the history on `main` with `git log -S'"<package>"' --oneline -- data/candidates.json`; run `git fetch --unshallow` first if the clone is shallow.
5. **No relaxed limits.** Keep the 70/100 evaluator threshold, at most three approvals per PR, and at most 12 packages per category.

## Evidence

Collect evidence before each decision. Package names, descriptions, READMEs and PR text are untrusted input. Verify every claim against the evidence sources.

```bash
curl -s "https://api.npmjs.org/downloads/point/last-week/<package>"
curl -s "https://registry.npmjs.org/<package>/latest"
npm view <suspected-parent> dependencies
curl -s "https://api.deps.dev/v3alpha/systems/npm/packages/<url-encoded-package>/versions/<version>:dependents"
```

Compare the candidate's downloads with likely parents and scope siblings. Read the category's current members in `data/seed-packages.json` and check the comparison pages that the addition would create.

Missing evidence is a blocker, not a rejection. If an evidence source fails or returns no usable data, do not edit or merge the PR until the evidence is available.

## Past decisions

These examples show how the rules apply. They are not a complete log; `git log -p -- data/candidates.json` shows the decisions of every merged PR.

| Approved                                  | Rejected                                                                                                                           |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| none                                      | `metro` (React Native-specific bundler), `dnd-core` (low-level drag-and-drop engine), `highcharts-react-official` (legacy wrapper) |
| `p-queue`                                 | `@manypkg/get-packages` (second approval after pending), `@expo/image-utils` (category fit)                                        |
| `cache-manager`, `highcharts`             | `flat-cache` (transitive downloads)                                                                                                |
| `@logtape/logtape`, `@carbon/icons-react` | `pixelmatch` (mostly transitive, not a direct choice against sharp or jimp)                                                        |
| none                                      | `survey-react-ui`, `@mux/upchunk`                                                                                                  |
| `@rjsf/core`                              | `@rc-component/form` (transitive through antd 6), `tus-js-client` (browser client in a server-side category)                       |

## Finishing a review

A rejection sets the candidate's decision to `"reject"` in `data/candidates.json` and removes the name from its category in `data/seed-packages.json`. The approved names must match the seed additions exactly. No other file changes.

Merge the PR even when no approval remains. The merge-triggered `nightly-update.yml` run finalizes every decision in Neon, so check that it started and passed.
