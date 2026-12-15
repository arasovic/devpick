# devpick

devpick compares npm packages side by side with real data: weekly downloads, GitHub activity, bundle size, release status, and an AI-written verdict for each comparison.

- Site: https://dp.arasmehmet.com
- MCP endpoint: https://dp-mcp.arasmehmet.com/mcp

## MCP server

The MCP Worker serves Streamable HTTP at `https://dp-mcp.arasmehmet.com/mcp` and exposes five read-only tools:

| Tool                  | What it returns                                                               |
| --------------------- | ----------------------------------------------------------------------------- |
| `search-packages`     | Packages indexed by devpick, matched by name or description                   |
| `compare-packages`    | Two packages side by side with metrics and the devpick verdict when available |
| `get-package-stats`   | npm, GitHub, bundle, status, and monthly download metrics for one package     |
| `get-trending`        | Trending packages, globally or within one category                            |
| `get-package-details` | Full package profile with metrics, AI guidance, categories, and comparisons   |

Local development and smoke commands for the Worker are in [`workers/mcp/README.md`](workers/mcp/README.md).

## Architecture

- **Site:** Astro static build (`output: 'static'`, no adapter) with React islands and Tailwind CSS. Every page is generated at build time from the database; there are no per-request database calls in pages.
- **Data:** Neon PostgreSQL through Drizzle ORM. The schema is `src/lib/schema.ts`; migrations are in `drizzle/migrations/`.
- **Hosting:** Cloudflare Pages serves `dist/`. Pages Functions in `functions/` add security headers and per-response CSP hashes, `Accept: text/markdown` negotiation, the anonymous feedback endpoint, and a same-origin analytics proxy.
- **MCP Worker:** a separate Cloudflare Worker in `workers/mcp/` (pnpm workspace package `@devpick/mcp`) that reads the same database.
- **Data collection:** scripts in `scripts/` pull npm downloads and metadata, GitHub repository stats, and bundle sizes (remote APIs with a local esbuild fallback).
- **AI content:** build-time generation through OpenRouter. Models and per-package context come from `data/ai-overrides.json`. Results are validated against schemas and the collected metrics before they are stored.
- **Catalog:** categories and packages are defined in `data/seed-packages.json`.

### GitHub Actions

| Workflow                   | Trigger                                                                | Job                                                                                                                |
| -------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `ci.yml`                   | Pull requests to `main`                                                | `pnpm test:ci`, `pnpm lint`, `pnpm format`, and the MCP Worker typecheck                                           |
| `nightly-update.yml`       | Daily 03:00 UTC, manual dispatch on `main`, closed weekly-discovery PR | Collect npm, GitHub, and bundle data, generate AI content, audit, build, deploy to Cloudflare Pages, ping IndexNow |
| `weekly-discovery.yml`     | Monday 06:00 UTC, manual dispatch                                      | Discover and AI-evaluate candidate packages, then open a review PR on `automation/weekly-discovery`                |
| `weekly-bundle-local.yml`  | Sunday 07:00 UTC, manual dispatch                                      | Measure bundle sizes locally with esbuild                                                                          |
| `weekly-backup.yml`        | Sunday 02:00 UTC, manual dispatch                                      | `pg_dump` the database and upload it to Google Drive                                                               |
| `facts-first-generate.yml` | Manual dispatch with explicit approval                                 | Regenerate AI content in facts-first mode and build, without deploy                                                |
| `facts-first-refresh.yml`  | Manual dispatch with explicit approval                                 | Refresh verified package facts under a dollar cap                                                                  |

The weekly discovery flow and its review rules are documented in [`docs/auto-growth.md`](docs/auto-growth.md) and [`docs/auto-growth-review.md`](docs/auto-growth-review.md).

## Prerequisites

- Node.js 22 (see `.node-version`)
- pnpm 10.6.5 (the `packageManager` field in `package.json`; `corepack enable` picks it up)
- A Neon PostgreSQL database
- An OpenRouter API key, only if you generate AI content
- A GitHub token, for GitHub data collection

## Setup

```bash
pnpm install
cp .env.example .env
```

Fill in `.env`:

| Variable                  | Purpose                                                                                |
| ------------------------- | -------------------------------------------------------------------------------------- |
| `DATABASE_URL`            | Neon PostgreSQL connection string. Required by the build and every database script.    |
| `GITHUB_TOKEN`            | GitHub token for `pnpm collect:github` and discovery metadata calls.                   |
| `GH_PAT_TOKEN`            | GitHub token that CI maps to `GITHUB_TOKEN`; locally `GITHUB_TOKEN` is enough.         |
| `OPENROUTER_API_KEY`      | OpenRouter key for AI generation, discovery classification, and candidate evaluation.  |
| `AI_BUDGET_LIMIT`         | Dollar cap for one content-generation run (default `1.50`).                            |
| `AI_FACT_BUDGET_LIMIT`    | Dollar cap for approved package-fact refreshes (default `0.50`).                       |
| `MAX_AUTO_APPROVE`        | Maximum packages the weekly evaluation may approve (default `3`).                      |
| `PUBLIC_UMAMI_WEBSITE_ID` | Optional Umami website ID. The tracker is injected only in production builds when set. |

### Database bootstrap

The build reads everything from the database, so it needs a populated Neon database. On an empty database:

```bash
pnpm db:migrate      # apply drizzle/migrations
pnpm seed            # categories and packages from data/seed-packages.json
pnpm collect:all     # npm, GitHub, and remote bundle data
pnpm generate:ai     # AI content via OpenRouter; shows a cost estimate and asks before it spends
```

`pnpm collect:bundle:local` measures bundle sizes with esbuild for packages the remote APIs miss. `pnpm generate:ai:dry-run` prints the estimate without calling a model.

## Development

```bash
pnpm dev             # Astro dev server
pnpm build           # agent skills, OG images, sitemap dates, then astro build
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

Run `pnpm deploy:site` from the repository root after `pnpm build`.

## License

[MIT](LICENSE)
