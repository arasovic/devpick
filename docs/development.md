# Development

How to set up, test and deploy devpick. The [README](../README.md) explains what the project does and why it is built this way.

## Prerequisites

- Node.js 22, version 22.23.4 or newer (see `.node-version`)
- pnpm 10.6.5 (the `packageManager` field in `package.json`; `corepack enable` picks it up)
- A Neon PostgreSQL database, only for the full catalog
- An OpenRouter API key, only if you generate AI content
- A GitHub token, for GitHub data collection

## Setup with sample data

The site runs without a database or any key. `data/sample-data.json` holds 15 packages and 39 comparisons:

```bash
pnpm install
pnpm dev:sample      # Astro dev server with the sample data
pnpm build:sample    # full build with the sample data
```

Social images appear in the dev server after the first build.

## Setup with a database

```bash
pnpm install
cp .env.example .env
```

### Environment variables

Fill in `.env`:

| Variable                  | Purpose                                                                                |
| ------------------------- | -------------------------------------------------------------------------------------- |
| `DATABASE_URL`            | Neon PostgreSQL connection string. Required by the build and every database script.    |
| `GITHUB_TOKEN`            | GitHub token for `pnpm collect:github` and discovery metadata calls.                   |
| `OPENROUTER_API_KEY`      | OpenRouter key for AI generation, discovery classification, and candidate evaluation.  |
| `AI_BUDGET_LIMIT`         | Dollar cap for one content-generation run (default `1.50`).                            |
| `MAX_AUTO_APPROVE`        | Maximum packages the weekly evaluation may approve (default `3`).                      |
| `PUBLIC_UMAMI_WEBSITE_ID` | Optional Umami website ID, public. The build adds the tracker only when the ID is set. |

The nightly build reads `PUBLIC_UMAMI_WEBSITE_ID` from the GitHub Actions variable of the same name.

### Database bootstrap

`pnpm build` reads everything from the database, so it needs a populated Neon database. On an empty database:

```bash
pnpm db:migrate      # apply drizzle/migrations
pnpm seed            # categories and packages from data/seed-packages.json
pnpm collect:all     # npm, GitHub, and remote bundle data
pnpm generate:ai     # AI content via OpenRouter; shows a cost estimate and asks before it spends
```

`pnpm collect:bundle:local` measures bundle sizes with esbuild for packages the remote APIs miss. It requires npm 11.15.0 or newer for `--allow-git=none` and `--allow-remote=none`; the nightly workflow pins npm 11.21.3. `pnpm generate:ai:dry-run` prints the estimate without calling a model.

## Commands

```bash
pnpm dev             # Astro dev server
pnpm build           # agent skills, OG images, sitemap dates, astro build, inline script check
pnpm generate:sample-data  # rewrite data/sample-data.json from the database
pnpm lint            # astro check
pnpm typecheck       # site, Pages Functions, and MCP Worker
pnpm format          # prettier --check .
```

To run the built site with its Pages Functions, copy `.dev.vars.example` to `.dev.vars` and fill it in. The feedback endpoint needs `DATABASE_URL` and `FEEDBACK_RATE_LIMIT_SECRET`; `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` are optional. Then:

```bash
pnpm build
pnpm dev:pages       # wrangler pages dev dist
```

## Tests

Assertion scripts live in `scripts/tests/` and are registered in `scripts/run-tests.ts`.

```bash
pnpm test                    # all CI-safe tests
pnpm test:list               # list registered tests with their tags
pnpm test:ci                 # what CI runs
pnpm test -- --name csp      # one test by name
pnpm test -- --tag security  # tests by tag
```

Live tests that call paid APIs are marked manual and run only with `--manual`.

## Deploy

Deploys use Wrangler and need Cloudflare credentials (`wrangler login` or `CLOUDFLARE_API_TOKEN`).

```bash
pnpm deploy:site     # Cloudflare Pages: deploys dist/ to the devpick project
pnpm deploy:mcp      # MCP Worker: deploys workers/mcp
pnpm deploy:all      # both, site first
```

Run `pnpm deploy:site` from the repository root after `pnpm build`. It stops before the upload when fewer than 90% of the catalog packages have a page in `dist/` or a Markdown variant is missing, so a sample build cannot go live.

## Architecture

- **Site:** Astro static build (`output: 'static'`, no adapter) with React islands and Tailwind CSS. Every page is generated at build time from the database; there are no per-request database calls in pages.
- **Data:** Neon PostgreSQL through Drizzle ORM. The schema is `src/lib/schema.ts`; migrations are in `drizzle/migrations/`.
- **Hosting:** Cloudflare Pages serves `dist/`. Pages Functions in `functions/` add security headers and a CSP with a fixed list of inline script hashes, `Accept: text/markdown` negotiation, the anonymous feedback endpoint, and a same-origin analytics proxy.
- **MCP Worker:** a separate Cloudflare Worker in `workers/mcp/` (pnpm workspace package `@devpick/mcp`) that reads the same database.
- **Data collection:** scripts in `scripts/` pull npm downloads and metadata, GitHub repository stats, and bundle sizes (remote APIs with a local esbuild fallback).
- **AI content:** build-time generation through OpenRouter. Models and per-package context come from `data/ai-overrides.json`. Results are validated against schemas and the collected metrics before they are stored.
- **Catalog:** categories and packages are defined in `data/seed-packages.json`.

### GitHub Actions

| Workflow               | Trigger                                                                | Job                                                                                                                |
| ---------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `ci.yml`               | Pull requests to `main`                                                | `pnpm test:ci`, `pnpm lint`, `pnpm format`, `pnpm typecheck`, and a checked sample build                           |
| `nightly-update.yml`   | Daily 03:00 UTC, manual dispatch on `main`, closed weekly-discovery PR | Collect npm, GitHub, and bundle data, generate AI content, audit, build, deploy to Cloudflare Pages, ping IndexNow |
| `weekly-discovery.yml` | Monday 06:00 UTC, manual dispatch                                      | Discover and AI-evaluate candidate packages, then open a review PR on `automation/weekly-discovery`                |
| `weekly-backup.yml`    | Sunday 02:00 UTC, manual dispatch                                      | `pg_dump` the database and upload it to Google Drive                                                               |

In a public repository, GitHub [disables scheduled workflows](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/disable-and-enable-workflows) after 60 days without repository activity. This applies to `nightly-update.yml`, `weekly-backup.yml`, and `weekly-discovery.yml`. To turn one on again, use the Actions tab or run `gh workflow enable <file>`, for example `gh workflow enable nightly-update.yml`.

The weekly discovery flow and its review rules are documented in [`docs/auto-growth.md`](auto-growth.md) and [`docs/auto-growth-review.md`](auto-growth-review.md).
