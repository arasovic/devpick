# Auto-Growth System - Operations Guide

## Purpose

The weekly workflow discovers npm packages, classifies them, evaluates them, auto-approves a limited set, updates the catalog, collects initial data, and opens a review PR. AI evaluates and approves candidates automatically; humans no longer edit candidate decisions in the normal workflow.

## Operational model

| Stage                                                   | Owner                          | Schedule             |
| ------------------------------------------------------- | ------------------------------ | -------------------- |
| Discovery, evaluation, approval, and initial collection | GitHub Actions                 | Monday 06:00 UTC     |
| Data change review and repository synchronization       | Human through the generated PR | After the weekly run |
| Full collection, content generation, build, and deploy  | GitHub Actions                 | Daily at 03:00 UTC   |

The weekly job updates candidate state in Neon and repository data before it opens the PR. It also attempts to seed approved packages and collect their npm and GitHub data. After a successful seed, the next nightly run can build and deploy from the updated database before PR merge. The PR is not a database or deployment gate, and closing the PR does not roll back database changes.

`pnpm seed` failure is logged and swallowed by the approval script. A PR and green checks therefore do not prove that approved package and category rows reached Neon. Review the full workflow log as well as the PR diff.

## Weekly automation

### 1. PR precheck

The workflow checks `automation/weekly-discovery` before doing any data work. If an open automation PR exists, the entire run is skipped. The fixed branch and open-PR check prevent duplicate weekly PRs.

### 2. Discovery

`pnpm discover` searches all configured database categories that have discovery search terms. The default limit is 30 candidates.

Before AI classification, discovery excludes:

- existing packages, candidates already recorded with any status, and file-blocklisted packages;
- `@types/*`, known vendor packages, infrastructure packages, and sub-packages;
- packages with npm popularity or quality below `0.3`;
- deprecated packages and packages below 10,000 weekly downloads;
- high-download packages with an implausibly low GitHub star ratio.

`google/gemini-2.5-flash-lite` classifies the remaining candidates in the scheduled workflow. Discovery takes this model from the shared `AI_MODEL` setting, whose default is defined in `scripts/lib/openai.ts`. Only medium- or high-confidence matches to an existing category are accepted. Discovery limits each category to 12 packages at classification time and writes candidates with `pending` status.

### 3. Evaluation

`pnpm evaluate` sends pending candidates and current category context to the primary `openai/gpt-4.1` model configured by the `evaluate` entry in `data/ai-overrides.json`. The runtime schema accepts only known candidates, valid decisions, scores from 0 to 100, non-empty reasoning, and known category overrides.

Candidates are sorted by score. An AI `approve` decision must score at least 70/100, and `MAX_AUTO_APPROVE=3` limits each run to three approvals. Missing decisions become score-zero rejects.

On a non-budget primary failure, including schema validation failure, the evaluation retries once with the shared `AI_MODEL` fallback, which is `google/gemini-2.5-flash-lite` in the scheduled workflow. Budget exhaustion does not fall back. For AI-call failures, no decision is applied when the budget is exceeded or both the primary and fallback calls fail. Other database, file, or summary errors can also make the script exit nonzero, including after earlier state changes.

The weekly evaluation budget is `$0.50`. Discovery classification uses a separate process with the default `$1.50` budget.

### 4. Approval and initial collection

The workflow runs `pnpm approve --auto-collect`.

It:

1. applies the generated approve, reject, and blocklist decisions;
2. runs the smart package filter again for approved candidates;
3. updates `data/seed-packages.json` and `data/blocklist.json`;
4. updates candidate statuses in Neon and attempts `pnpm seed`;
5. clears `data/candidates.json`;
6. collects npm and GitHub data only for newly approved packages.

Bundle data, AI content, audits, the site build, and deployment are not part of this scoped collection.

### 5. Automation PR

If `data/` changed, the workflow creates or updates `automation/weekly-discovery` with `--force-with-lease` and opens a PR against `main`. It never commits directly to `main`. If no data changed, it exits without a branch update or PR.

The PR is the review and repository synchronization surface. It is not a rollback mechanism for Neon.

### 6. Nightly handoff

At 03:00 UTC, the nightly workflow reads the current Neon data and runs:

1. npm and GitHub collection;
2. remote bundle collection and local esbuild fallback;
3. AI content generation;
4. metric audit and repair;
5. OG generation and the static site build;
6. Markdown verification;
7. Cloudflare Pages deployment and IndexNow submission.

After a successful weekly seed, nightly deployment does not wait for PR merge. If seed fails, repository data and Neon may be out of sync.

## Review with GitHub CLI

List and inspect the automation PR:

```bash
gh pr list --base main --head automation/weekly-discovery --state open
gh pr view automation/weekly-discovery
gh pr diff automation/weekly-discovery
gh pr checks automation/weekly-discovery
```

Verify that approved packages are in the intended category, seed changes match the Actions summary, blocklist changes are intentional, and all checks are green. Checks are insufficient because a seed failure can be swallowed. Inspect the full workflow log and require this negative filter to return no matches:

```bash
gh run list --workflow weekly-discovery.yml --limit 5
gh run view <run-id> --log | rg '\[ERROR\] Seed failed|\[ERROR\] Auto-collect failed'
```

Then synchronize `main`:

```bash
gh pr merge --squash --delete-branch automation/weekly-discovery
```

If the PR is wrong, do not assume closing it is sufficient. The weekly job may already have changed Neon. Reconcile the database and repository data before the next nightly run.

## Manual and diagnostic commands

```bash
# Discovery
pnpm discover
pnpm discover:dry-run
pnpm discover -- --max 10
pnpm discover -- --category testing

# Evaluation
pnpm evaluate
pnpm evaluate:dry-run
pnpm evaluate -- --max 2

# Approval
pnpm approve
pnpm approve:dry-run
pnpm approve -- --auto-collect
```

`pnpm discover:dry-run` suppresses database writes but still rewrites `data/candidates.json`. `pnpm evaluate:dry-run` and `pnpm approve:dry-run` do not write their normal outputs.

Use the manual commands for diagnosis or recovery, not as the normal weekly routine. The workflow command remains `pnpm approve --auto-collect`.

## Safety controls and limits

- Discovery defaults to 30 candidates and classification caps a category at 12 packages.
- npm popularity and quality must each be at least `0.3`; weekly downloads must be at least 10,000.
- Deprecated, vendor, infrastructure, sub-package, and suspicious star/download candidates are filtered.
- Evaluation requires 70/100 and allows at most three approvals through `MAX_AUTO_APPROVE=3`.
- Runtime schemas reject malformed or unknown AI decisions; evaluation uses one fallback attempt and then fails closed.
- The shared `db-writer` concurrency group permits at most one running and one pending workflow by default. `cancel-in-progress: false` protects the running workflow, but a newer run may replace an existing pending run.
- An open automation PR skips the next weekly run.
- There is no last-publish-within-two-years discovery filter.
- The 12-package cap is enforced during classification, not as a universal post-approval database constraint.

## Troubleshooting

### No weekly PR

Check for an existing automation PR and inspect the latest workflow run:

```bash
gh pr list --base main --head automation/weekly-discovery --state open
gh run list --workflow weekly-discovery.yml --limit 5
gh run view <run-id> --log-failed
```

Zero candidates may mean exclusions or filters removed every result, but it can also follow degraded npm or GitHub requests. Check the Actions summary and warning counters before concluding coverage is complete.

### Failed auto-collection with a PR present

The publish step can still create a PR after scoped auto-collection fails. Do not merge only because the PR exists. Inspect the failed logs, verify Neon and repository state, then rerun or reconcile the failed collection.

### Seed failure with green checks

`pnpm seed` failure is emitted as `[ERROR] Seed failed` but does not fail the approval step by itself. `gh run view <run-id> --log-failed` is not enough for this case because the step may be green. Search the full log with the negative filter above. If it matches, do not merge based on the PR alone; reconcile `data/seed-packages.json`, package rows, and category links in Neon, then rerun the scoped collectors.

### Removing an automatically approved package

Editing `data/seed-packages.json` alone does not remove existing Neon package or category rows. Treat removal as a database and repository reconciliation task; verify both states before the nightly build.

## File reference

| File                                     | Purpose                                                             |
| ---------------------------------------- | ------------------------------------------------------------------- |
| `.github/workflows/weekly-discovery.yml` | Weekly automation, branch publication, and PR creation              |
| `.github/workflows/nightly-update.yml`   | Full collection, build, deployment, and IndexNow                    |
| `data/candidates.json`                   | Transient generated discovery/evaluation report; approval clears it |
| `data/seed-packages.json`                | Repository source of truth for category membership                  |
| `data/blocklist.json`                    | Permanent file-backed exclusions                                    |
| `data/ai-overrides.json`                 | Primary evaluation model configuration                              |
| `scripts/discover-packages.ts`           | Discovery, filters, and category classification                     |
| `scripts/evaluate-candidates.ts`         | AI scoring and automatic decisions                                  |
| `scripts/approve-packages.ts`            | Seed updates, status updates, and scoped collection                 |
| `scripts/lib/openai.ts`                  | Shared default/fallback model and process budget                    |
