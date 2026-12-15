# Auto-Growth System - Operations Guide

## Purpose

The auto-growth system discovers npm packages, evaluates candidates, prepares a review PR, and promotes approved catalog changes only after merge. AI evaluates and approves candidates automatically; humans review the generated repository changes and control production promotion through the PR.

## Production boundary

```text
discovery -> evaluation -> PR review -> merge -> Neon seed -> collect -> build -> deploy
```

The weekly workflow may write candidate and evaluation metadata to Neon before review. It does not seed package/category rows, collect package metrics, build the site, or deploy. The automation PR is the production gate for package and category changes.

Closing an automation PR without merging runs the discard path. Decisions included in the PR become rejected with `pr_closed_unmerged`; deliberately deferred candidates remain pending for the next weekly evaluation. Proposed package/category changes never reach Neon or the site.

## Operational model

| Stage                                     | Owner                          | Schedule                                 |
| ----------------------------------------- | ------------------------------ | ---------------------------------------- |
| Discovery, evaluation, and PR preparation | GitHub Actions                 | Monday 06:00 UTC                         |
| Data review and merge                     | Human through the generated PR | After the weekly run                     |
| Merge validation and atomic Neon seed     | GitHub Actions                 | Immediately after a package-adding merge |
| Full collection, build, and deploy        | GitHub Actions                 | After promotion and daily at 03:00 UTC   |

The five database-writing workflows (`nightly-update`, `weekly-discovery`, `weekly-bundle-local`, `facts-first-generate`, `facts-first-refresh`) share the `db-writer` concurrency group with `queue: max`. One run executes at a time and queued runs are retained.

## Weekly automation

### 1. PR precheck

The workflow checks `automation/weekly-discovery` before doing data work. If an open automation PR exists, the precheck fails with a `Weekly discovery blocked` error and the entire run is skipped.

### 2. Discovery

`pnpm discover` ranks open database categories by catalog coverage first and by the latest complete seven-day npm download total second. A day is complete only when every current package has data. Downloads are an ecosystem adoption proxy, not search volume or site demand. The default plan selects nine priority categories plus three ISO-week rotating exploration categories, runs at most 24 npm searches, enriches at most 60 candidates, and classifies at most 30 candidates. Each enrichment makes one registry and one download request plus an optional GitHub request. Categories already at the 12-package limit are excluded before network or AI work.

Before AI classification, discovery excludes:

- existing packages, candidates already recorded with any status, and file-blocklisted packages;
- `@types/*`, known vendor packages, infrastructure packages, and sub-packages;
- packages with npm popularity or quality below `0.3`;
- deprecated packages and packages below 10,000 weekly downloads;
- high-download packages with an implausibly low GitHub star ratio.

Search results are interleaved by source category before the detail budget is applied, so one category cannot consume the global budget. `openai/gpt-6-luna` at reasoning effort `none` classifies the remaining candidates against their source category only. Classification never falls back to another model; a failed call counts as an AI error and the candidate is skipped. AI errors raise a warning annotation and a Step Summary row, and the run fails when every classification fails. Only medium- or high-confidence matches are accepted.

### 3. Evaluation

`pnpm evaluate` sends pending candidates to the `openai/gpt-6-sol` evaluation model configured in `data/ai-overrides.json`, with reasoning effort `none`. The effort must stay explicit: at the default effort the model spends output tokens on reasoning and truncates under the `n × 100 + 200` output budget. Candidates go out in sequential chunks of at most 20 per call, because larger batches broke candidate name fidelity. Each chunk is validated against its own candidate names, and every chunk must succeed. Runtime validation accepts only known candidates, valid decisions, scores from 0 to 100, non-empty reasoning, and known category overrides.

Each successful evaluation assigns one immutable `eval:<uuid>` revision to every candidate in its report. Merge and close finalization require the Neon row to still carry that exact revision, so a stale closed-PR workflow cannot mutate candidates reevaluated by a newer PR.

An AI `approve` decision must score at least 70/100. `MAX_AUTO_APPROVE=3` limits each run to three approvals. A valid approval beyond that budget remains pending for a later run instead of becoming permanently rejected. Evaluation reserves remaining category slots in score order and rejects out-of-target overrides or approvals that would exceed 12 packages. Missing decisions become score-zero rejects.

Evaluation never falls back to another model. When `openai/gpt-6-sol` fails, including on schema validation failure or budget exhaustion, evaluation fails closed: the run stops, nothing is approved, and every candidate stays pending for the next run. The weekly evaluation budget is `$0.50`; discovery uses its separate default `$1.50` process budget.

### 4. PR preparation

The workflow runs `pnpm approve --prepare-pr`. This mode:

1. runs the smart package filter again for approved candidates;
2. prepares `data/seed-packages.json` and `data/blocklist.json`;
3. preserves the complete decision report in `data/candidates.json` for review and merge validation;
4. leaves Neon candidate statuses pending until merge;
5. skips `pnpm seed` and all collectors.

Only `data/seed-packages.json`, `data/candidates.json`, and `data/blocklist.json` are staged. The workflow creates or updates `automation/weekly-discovery` and opens a PR against `main`; it never commits directly to `main`.

The publish step pushes and opens the PR with the `AUTOMATION_PR_TOKEN` secret: a fine-grained personal access token limited to this repository, with Contents and Pull requests read and write access. A PR opened with the built-in `GITHUB_TOKEN` would leave its `pull_request` CI runs waiting for manual approval, and an unapproved run later shows as a failed run with no jobs. The built-in token is read-only and only checks PR state. If the secret is missing, the publish step fails and every decision stays pending.

PR publication failure therefore leaves every decision recoverable as pending. The publish step requires the entire preparation job to remain successful.

Closing the published PR without merge atomically discards its non-deferred candidate decisions. This prevents a rejected PR from being recreated by the next weekly run while preserving candidates deferred only because the three-approval budget was exhausted.

If a closed PR is reopened and merged before its candidates are reevaluated, merge finalization can safely transition the same revision from `pr_closed_unmerged` to the reviewed decisions. A stale close or merge run fails cardinality validation without partially changing candidate state.

## Merge promotion

Merging the same-repository `automation/weekly-discovery` PR into `main` starts the production pipeline immediately. The job runs these steps and checks out the exact merge commit after step 1:

1. rejects PR files outside the three-file automation allowlist;
2. validates the seed delta against the PR base commit;
3. allows no category metadata changes, removals, duplicate memberships, or more than three additions;
4. requires every approved package name and target category in the report to exactly match seed additions;
5. atomically finalizes every approve, reject, and blocklist decision in Neon while allowing safe workflow reruns;
6. verifies every added package has `approved` candidate status in Neon;
7. rejects any category that would exceed the 12-package limit;
8. writes the actual category coverage delta to the Actions summary;
9. seeds only the packages added by that PR, runs all seed writes in one Neon transaction, and fails immediately on an error;
10. collects npm, GitHub, remote bundle, and local bundle data;
11. generates AI content and audits metrics;
12. builds and verifies the site;
13. deploys to Cloudflare Pages and submits IndexNow URLs.

The merge-triggered job only accepts a merged PR targeting `main`, from `automation/weekly-discovery`, in the same repository. It does not use `pull_request_target`.

A metadata-only automation PR with no package additions finishes after validation without seeding, collecting, building, or deploying.

The scheduled nightly path runs collection through deployment at 03:00 UTC without seeding repository changes. Manual dispatch is allowed only from `main`, runs on demand, and follows the same collection-to-deploy path.

## Review with GitHub CLI

```bash
gh pr list --base main --head automation/weekly-discovery --state open
gh pr view automation/weekly-discovery
gh pr diff automation/weekly-discovery
gh pr checks automation/weekly-discovery
```

Confirm that additions are in existing intended categories, there are at most three new packages, no package/category membership was removed, blocklist changes are intentional, only the three allowed data files changed, and checks pass.

```bash
gh pr merge --squash --delete-branch automation/weekly-discovery
gh run list --workflow nightly-update.yml --limit 5
gh run view <run-id> --log-failed
```

Do not merge a PR whose diff contains unexpected files or seed removals. Closing it without merging prevents package/category and site promotion.

The package-level review rules are in [auto-growth-review.md](auto-growth-review.md).

## Manual and diagnostic commands

```bash
pnpm discover
pnpm discover:dry-run
pnpm discover -- --max 10
pnpm discover -- --category queue
pnpm discover -- --category-budget 8 --detail-budget 40

pnpm evaluate
pnpm evaluate:dry-run
pnpm evaluate -- --max 2

pnpm approve
pnpm approve:dry-run
pnpm approve -- --prepare-pr
pnpm approve -- --auto-collect

gh workflow run nightly-update.yml --ref main
```

`pnpm discover:dry-run` suppresses database writes and does not write `data/candidates.json`. `pnpm evaluate:dry-run` and `pnpm approve:dry-run` do not write their normal outputs. `--prepare-pr` and `--auto-collect` are mutually exclusive.

Use `pnpm approve -- --prepare-pr` for automation-compatible PR preparation. Direct approval modes are diagnostic or recovery tools; their seed and collection failures propagate as nonzero exits. Manual nightly dispatch does not promote seed changes.

## Troubleshooting

### No weekly PR

```bash
gh pr list --base main --head automation/weekly-discovery --state open
gh run list --workflow weekly-discovery.yml --limit 5
gh run view <run-id> --log-failed
```

An open automation PR fails the run at the precheck. Zero candidates can also mean every result was excluded or filtered; check the Actions summary and warning counters.

### Merge did not deploy

Inspect the merge-triggered `nightly-update.yml` run. A scope violation, invalid seed delta, missing Neon approval status, seed failure, collector failure, build failure, or deploy failure stops downstream steps.

```bash
gh run list --workflow nightly-update.yml --event pull_request --limit 10
gh run view <run-id> --log-failed
```

For a transient failure or a Neon-only state correction, rerun the same merge-triggered job with `gh run rerun <run-id>`. For an invalid scope or seed delta, revert or correct the merged repository data in a separate reviewed change; rerunning the old job still uses its original event SHA. A new manual dispatch cannot bypass merge validation, and a later promotion cannot seed an earlier failed PR's additions.

### Removing a package

The automation promotion validator rejects removals. Package removal is a separate repository and database reconciliation operation and must not be smuggled through the weekly automation PR.

## File reference

| File                                     | Purpose                                                         |
| ---------------------------------------- | --------------------------------------------------------------- |
| `.github/workflows/weekly-discovery.yml` | Discovery, evaluation, PR preparation, and PR creation          |
| `.github/workflows/nightly-update.yml`   | Merge validation, seed, collection, build, deploy, and IndexNow |
| `data/candidates.json`                   | Transient discovery/evaluation report                           |
| `data/seed-packages.json`                | Repository source of truth for category membership              |
| `data/blocklist.json`                    | Permanent file-backed exclusions                                |
| `scripts/approve-packages.ts`            | Candidate decisions and PR preparation modes                    |
| `scripts/validate-seed-promotion.ts`     | Merge-time seed and candidate-status validation                 |
| `scripts/finalize-closed-candidates.ts`  | Closed-PR candidate decision discard                            |
| `scripts/lib/discovery-targeting.ts`     | Category selection, budgets, and fair candidate ordering        |
| `scripts/lib/seed-promotion.ts`          | Pure seed-delta validation                                      |
