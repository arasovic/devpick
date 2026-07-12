# Auto-Growth System - Operations Guide

## Purpose

The auto-growth system discovers npm packages, evaluates candidates, prepares a review PR, and promotes approved catalog changes only after merge. AI evaluates and approves candidates automatically; humans review the generated repository changes and control production promotion through the PR.

## Production boundary

```text
discovery -> evaluation -> PR review -> merge -> Neon seed -> collect -> build -> deploy
```

The weekly workflow may write candidate and evaluation metadata to Neon before review. It does not seed package/category rows, collect package metrics, build the site, or deploy. The automation PR is the production gate for package and category changes.

Closing an automation PR without merging leaves its candidate metadata in Neon. Those candidates remain excluded from later discovery, but their proposed package/category changes never reach Neon or the site.

## Operational model

| Stage                                     | Owner                          | Schedule                                 |
| ----------------------------------------- | ------------------------------ | ---------------------------------------- |
| Discovery, evaluation, and PR preparation | GitHub Actions                 | Monday 06:00 UTC                         |
| Data review and merge                     | Human through the generated PR | After the weekly run                     |
| Merge validation and atomic Neon seed     | GitHub Actions                 | Immediately after a package-adding merge |
| Full collection, build, and deploy        | GitHub Actions                 | After promotion and daily at 03:00 UTC   |

All three database-writing workflows use the shared `db-writer` concurrency group with `queue: max`. One run executes at a time and queued runs are retained.

## Weekly automation

### 1. PR precheck

The workflow checks `automation/weekly-discovery` before doing data work. If an open automation PR exists, the entire run is skipped.

### 2. Discovery

`pnpm discover` searches configured database categories. The default limit is 30 candidates.

Before AI classification, discovery excludes:

- existing packages, candidates already recorded with any status, and file-blocklisted packages;
- `@types/*`, known vendor packages, infrastructure packages, and sub-packages;
- packages with npm popularity or quality below `0.3`;
- deprecated packages and packages below 10,000 weekly downloads;
- high-download packages with an implausibly low GitHub star ratio.

`google/gemini-2.5-flash-lite` classifies the remaining candidates. Only medium- or high-confidence matches to an existing category are accepted. Discovery limits each category to 12 packages at classification time.

### 3. Evaluation

`pnpm evaluate` sends pending candidates to the primary `openai/gpt-4.1` model configured in `data/ai-overrides.json`. Runtime validation accepts only known candidates, valid decisions, scores from 0 to 100, non-empty reasoning, and known category overrides.

An AI `approve` decision must score at least 70/100. `MAX_AUTO_APPROVE=3` limits each run to three approvals. Missing decisions become score-zero rejects.

On a non-budget primary failure, including schema validation failure, evaluation retries once with the `google/gemini-2.5-flash-lite` fallback. Budget exhaustion does not fall back. The weekly evaluation budget is `$0.50`; discovery uses its separate default `$1.50` process budget.

### 4. PR preparation

The workflow runs `pnpm approve --prepare-pr`. This mode:

1. applies approve, reject, and blocklist decisions to candidate metadata;
2. runs the smart package filter again for approved candidates;
3. prepares `data/seed-packages.json` and `data/blocklist.json`;
4. clears `data/candidates.json`;
5. skips `pnpm seed` and all collectors.

Only `data/seed-packages.json`, `data/candidates.json`, and `data/blocklist.json` are staged. The workflow creates or updates `automation/weekly-discovery` and opens a PR against `main`; it never commits directly to `main`.

Candidate status updates must affect exactly one Neon row each. Any missing row or database error fails the approval step, and the PR publish step requires the entire job to remain successful.

## Merge promotion

Merging the same-repository `automation/weekly-discovery` PR into `main` starts the production pipeline immediately. The job checks out the exact merge commit and:

1. rejects PR files outside the three-file automation allowlist;
2. validates the seed delta against the PR base commit;
3. allows no category metadata changes, removals, duplicate memberships, or more than three additions;
4. verifies every added package has `approved` candidate status in Neon;
5. seeds only the packages added by that PR, runs all seed writes in one Neon transaction, and fails immediately on an error;
6. collects npm, GitHub, remote bundle, and local bundle data;
7. generates AI content and audits metrics;
8. builds and verifies the site;
9. deploys to Cloudflare Pages and submits IndexNow URLs.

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

## Manual and diagnostic commands

```bash
pnpm discover
pnpm discover:dry-run
pnpm discover -- --max 10
pnpm discover -- --category testing

pnpm evaluate
pnpm evaluate:dry-run
pnpm evaluate -- --max 2

pnpm approve
pnpm approve:dry-run
pnpm approve -- --prepare-pr
pnpm approve -- --auto-collect

gh workflow run nightly-update.yml --ref main
```

`pnpm discover:dry-run` suppresses database writes but still rewrites `data/candidates.json`. `pnpm evaluate:dry-run` and `pnpm approve:dry-run` do not write their normal outputs. `--prepare-pr` and `--auto-collect` are mutually exclusive.

Use `pnpm approve -- --prepare-pr` for automation-compatible PR preparation. Direct approval modes are diagnostic or recovery tools; their seed and collection failures propagate as nonzero exits. Manual nightly dispatch does not promote seed changes.

## Troubleshooting

### No weekly PR

```bash
gh pr list --base main --head automation/weekly-discovery --state open
gh run list --workflow weekly-discovery.yml --limit 5
gh run view <run-id> --log-failed
```

An open automation PR skips the run. Zero candidates can also mean every result was excluded or filtered; check the Actions summary and warning counters.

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
| `scripts/lib/seed-promotion.ts`          | Pure seed-delta validation                                      |
