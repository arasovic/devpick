# Auto-Growth System — User Guide

## What is this?

A semi-automatic system that discovers new npm packages weekly and adds them to devpick.co after your manual review. Nothing happens without your explicit approval.

## What runs automatically vs. what you do manually

| Step                                | Who/What                   | When                 |
| ----------------------------------- | -------------------------- | -------------------- |
| 1. Discovery                        | GitHub Actions (automatic) | Monday 06:00 UTC     |
| 2. Review                           | **You** (manual)           | Anytime after Monday |
| 3. Approve                          | **You** (manual)           | After review         |
| 4. Data collection + build + deploy | GitHub Actions (automatic) | Nightly 03:00 UTC    |

## The Full Workflow

### Step 1: Discovery (automatic)

Every Monday at 06:00 UTC, GitHub Actions runs `pnpm discover`:

1. Searches npm registry for packages related to all 38 categories
2. Filters out low-quality, deprecated, unpopular packages
3. Uses AI (GPT-4o-mini) to classify each package into a category
4. Writes results to `data/candidates.json` and commits it to the repo

**You don't need to do anything.** The workflow pushes `candidates.json` to your repo automatically.

### Step 2: Review (you do this)

Pull the latest changes and open `data/candidates.json`:

```bash
git pull
```

The file looks like this:

```json
{
  "candidates": [
    {
      "name": "effect",
      "description": "A fully-fledged functional effect system for TypeScript",
      "suggestedCategory": "state-management",
      "weeklyDownloads": 125000,
      "stars": 8400,
      "decision": "pending"    <-- change this
    }
  ]
}
```

For each candidate, change `"decision"` to one of:

| Decision      | What happens                                                           |
| ------------- | ---------------------------------------------------------------------- |
| `"approve"`   | Added to the site. Goes into `seed-packages.json` → nightly builds it. |
| `"reject"`    | Skipped this time. Won't be suggested again in future batches.         |
| `"blocklist"` | Permanently excluded. Never suggested again.                           |
| `"pending"`   | Skipped (no action taken).                                             |

Optional: add `"categoryOverride": "validation"` to override the AI's suggested category.

### Step 3: Approve (you do this)

```bash
pnpm approve
```

This does:

1. Reads your decisions from `candidates.json`
2. Adds approved packages to `data/seed-packages.json` (alphabetically)
3. Runs `pnpm seed` to insert new packages into the database
4. Updates blocklist.json with blocklisted packages
5. Clears `candidates.json`

Then commit and push:

```bash
git add data/
git commit -m "approve: add 5 new packages"
git push
```

### Step 4: Nightly build (automatic)

The existing nightly workflow (03:00 UTC) automatically:

1. Collects npm/GitHub/bundle data for all packages (including new ones)
2. Generates AI content (comparisons, summaries) for new packages
3. Generates OG images for new pages
4. Builds and deploys to devpick.co

**New packages appear on the site the next morning after approval.**

## CLI Commands

```bash
# Discovery
pnpm discover                              # Full discovery (writes to DB + candidates.json)
pnpm discover --dry-run                    # Preview only, no DB writes
pnpm discover --max 10                     # Limit to 10 candidates
pnpm discover --category testing           # Only search one category
pnpm discover --dry-run --category charts  # Combine flags

# Approval
pnpm approve                               # Process decisions from candidates.json
pnpm approve --dry-run                     # Preview what would happen
pnpm approve --auto-collect                # Also run collect:npm + collect:github after
```

## Typical Weekly Routine

```
Monday morning:
  git pull
  # candidates.json has new suggestions from the weekly cron

Review:
  # Open data/candidates.json
  # Set decisions: approve / reject / blocklist

Apply:
  pnpm approve
  git add data/ && git commit -m "approve: add N packages" && git push

Next morning:
  # Nightly build picks up new packages → site updated
```

## Safety Controls

- **Max 12 packages per category** — prevents quadratic growth in comparisons
- **Max 30 candidates per discovery run** — controlled weekly growth
- **Human review required** — nothing is added without your explicit approval
- **Blocklist** — permanently exclude packages (data/blocklist.json)
- **Quality filters** — only packages with >10K weekly downloads, >0.3 npm quality score
- **No stale packages** — last publish must be within 2 years

## Troubleshooting

### "No candidates to process"

`candidates.json` is empty or all decisions are still `"pending"`. Run `pnpm discover` first or set decisions.

### Discovery finds 0 candidates

All discoverable packages are already in the DB, blocklist, or rejected. The site has good coverage for the current categories.

### Want to re-discover after clearing rejections

Rejected packages won't be suggested again. To reset, delete rows from the `candidates` table in Neon with `status = 'rejected'`.

### Want to add a package manually (skip discovery)

Just edit `data/seed-packages.json` directly, add the package name to the right category, then:

```bash
pnpm seed && git add data/ && git commit -m "add: package-name" && git push
```

The nightly build will collect data and generate content for it.

## File Reference

| File                                     | Purpose                                          |
| ---------------------------------------- | ------------------------------------------------ |
| `data/candidates.json`                   | Discovery output. You edit decisions here.       |
| `data/seed-packages.json`                | Master package list. Approve adds packages here. |
| `data/blocklist.json`                    | Permanently excluded packages.                   |
| `scripts/discover-packages.ts`           | Discovery script.                                |
| `scripts/approve-packages.ts`            | Approval script.                                 |
| `.github/workflows/weekly-discovery.yml` | Monday cron job.                                 |
| `.github/workflows/nightly-update.yml`   | Nightly build + deploy.                          |
