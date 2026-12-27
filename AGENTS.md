# devpick Project Rules

This file is the source of truth for project rules.

## Project Overview

SEO-driven, static-first npm package comparison platform. Overview and technical decisions: `README.md`. Setup, environment variables, commands, tests, deploy, and architecture: `docs/development.md`.

## Domain

The site lives at `https://dp.arasmehmet.com` since 2026-12-08; the MCP endpoint is `https://dp-mcp.arasmehmet.com/mcp`. The former domain devpick.co redirects to the new hosts.

## Tech Stack

- Frontend: Astro (static mode, NO adapter) + React Islands
- Database: Neon PostgreSQL + Drizzle ORM
- Hosting: Cloudflare Pages
- AI: OpenRouter build-time generation and discovery category classification (`openai/gpt-6-luna` at reasoning effort `none`); weekly candidate evaluation uses `openai/gpt-6-sol` at reasoning effort `none`. No AI call falls back to another model.
- Cron: GitHub Actions
- Language: TypeScript everywhere
- Package manager: pnpm

## Site Language

- English: primary (default, no URL prefix). The site is English only today.
- Astro built-in i18n, NOT a third-party i18n library

## Design

- Dark + Light mode with toggle
- Mobile-first (Google mobile-first indexing)
- Tailwind CSS for styling
- Monospace for package names/stats, sans-serif for body

## Design System Discipline

Full spec: `docs/design-system.md`. Six iteration-resistant rules apply to ALL frontend changes:

1. **Side-by-side discipline.** Combined cross-package values are forbidden on comparison pages. Per-package, parallel-column, or explicit ratio/delta only. (Permitted exception: ecosystem aggregations like category footprint.)
2. **Typography is semantic.** Numbers use `type-mono` / `type-mono-strong`. Headlines use `type-display` (italic variant `type-display-italic` for `vs.` token). Eyebrows use `type-eyebrow` / `type-eyebrow-scarlet`. Body uses `type-body`. No mixing.
3. **Closed semantic palette.** Three accents: `text-amber` (info / eyebrow), `text-scarlet` (critical / verdict-rule / deprecated / brand vs. token), `text-go` (active / positive delta). A fourth accent indicates a hierarchy problem, not a missing color.
4. **1px rules, not borders.** No `rounded-*`, no `shadow-*` (exception: gameplay feedback in PackageCatcher — catcher glow + banner pop), no `backdrop-blur-*`. Component separation uses `border-rule` (light) / `border-rule-dark` (dark), or `border-dotted border-rule` for inner row separators.
5. **Verdict block construction.** Use the `<VerdictBlock>` primitive only. Structure: 1px scarlet rule on top → VERDICT eyebrow → body content. No left bars, no background tints, no boxes. Two-callout variants (When-to-use / When-NOT-to-use): same top-rule pattern, semantic colors `bg-go` and `bg-scarlet`.
6. **Sealed status vocabulary.** `ACTIVE` (green), `STALE` (amber), `DEPRECATED` (scarlet). Use `getPackageStatus(pkg)` from `src/lib/status.ts`. New status types require system-level review.

### Forbidden Tailwind utilities (codebase-wide)

- Color: the `stone-*`, `zinc-*`, `amber-N`, `emerald-*`, `red-N`, `blue-*`, `accent-*` and `surface-*` color families on any property (`text-`, `bg-`, `border-`, `ring-`, `fill-`, `divide-`, ...). Use the tokens instead: `text-amber`, `text-scarlet`, `bg-scarlet/10`.
- Shape: any `rounded-*`, any `shadow-*` (gameplay exception only), any `backdrop-blur-*`
- Motion: `transition-*`, `duration-*` (gameplay `animate-pulse` / `animate-bounce` allowed)
- Layout: `font-extrabold`, `tracking-tight` (use `type-display` instead), `font-mono` (use `type-mono`)

### Brand voice — npm-native vocabulary

Permitted: `package`, `category`, `comparison`, `verdict`, `downloads / week`, `stars`, `bundle`, `version`, `published`, `latest`, `active`, `stale`, `deprecated`.

Forbidden jargon: `vehicle`, `sector`, `mission`, `flight director`, `ground control`, `orbit`, `telemetry feed`, `LIVE` status, callsigns like `DPK-26` or `005.74/R31R`. Atmosphere stays visual (palette, typography, layout); vocabulary stays inside npm/github reality.

### Punctuation rules

No em-dash (`—`) in user-facing copy. Replace with `·` (interpunct), `;`, `.`, or rephrase. Applies to: widget headings, microcopy, button labels, marketing strings, OG copy, AI prompt instructions that produce user-facing text. Internal docs (`AGENTS.md`, `docs/`, code comments) are exempt — em-dashes in headings/notes are fine.

### Container width

Single source of truth: `<Base contentWidth="X">` prop. Page-type → width:

- `"wide"` (1100px): home, comparisons, packages, /best/[category], /best, pkg/[...name], [comparison], 404
- `"narrow"` (640px): about (long-form prose only)
- `"detail"` / `"small"` available but currently unused — primary pages all use wide for telemetry density

## Repository

- Public under the MIT license (`LICENSE`). Security reports follow `SECURITY.md`.

## Quick DB Queries

- `tsx -e` runs inline code as CJS — top-level `await` NOT supported
- Always wrap in async IIFE: `(async () => { ... })();`
- Example: `npx tsx -e "import 'dotenv/config'; import { neon } from '@neondatabase/serverless'; const sql = neon(process.env.DATABASE_URL); (async () => { console.table(await sql\`SELECT 1\`); })();"`

## Code Rules

- No comments in code (self-documenting via clear naming)
- English only in code (variables, types, comments if truly necessary)
- Do not use Next.js — this project uses Astro
- Do not use Vercel — this project uses Cloudflare Pages
- Astro stays static-only: `output: 'static'`, no Astro adapter, no SSR pages, no per-request DB calls in `.astro` files. Cloudflare Pages Functions (`functions/`) and separate Cloudflare Workers (`workers/`) are permitted as platform-level extensions for content negotiation, agent surfaces (MCP), and dynamic routing. All persistent data flows through the Neon HTTP driver from build-time scripts in `scripts/`, and (when a Function/Worker needs runtime data) from the Function/Worker itself.
- Agent-readiness Markdown variants are static `.md.ts` endpoints. `Accept: text/markdown` negotiation lives in the root Pages middleware, and runtime Link headers must be added through `functions/lib/security-headers.ts` as well as `public/_headers` because Cloudflare Pages `_headers` does not cover Pages Function responses.
- The CSP allows only the inline scripts in `inlineScriptHashes` (`functions/lib/security-headers.ts`). `pnpm build` fails on any other inline script except JSON-LD and prints its hash. Add a hash by hand, after you have read the script; never generate the list from the build output. An Astro upgrade can change the Astro hashes, so run `pnpm build` before you merge one.
- Package route slugs may end in file-like suffixes such as `.js`; middleware asset bypass rules must not skip `/pkg/*` pages solely because the pathname has an extension.
- `Accept: text/markdown` negotiation must compare q-values against explicit HTML and wildcard fallback preferences. Serve Markdown only when `text/markdown` is acceptable and not lower priority than `text/html`, `application/xhtml+xml`, `text/*`, or `*/*`.
- Handle missing data gracefully — never show empty pages
- All build queries live in `src/lib/build-data.ts`. With `SAMPLE_DATA=<file>` it reads that JSON file and never imports the database module. Only `build:sample`, `dev:sample` and tests set it; `pnpm build` and the nightly must not.
- After a change to a table in `buildTables`, run `pnpm generate:sample-data`; a test compares the columns. The script leaves `quill` without GitHub, bundle and AI rows on purpose.
- Client-side search with Fuse.js (no server-side search)
- All comparison slugs alphabetically ordered (redux-vs-zustand, not zustand-vs-redux)
- The npm registry names the repository of a package; when that is a side repository, add the main one to `REPOSITORY_OVERRIDES` in `scripts/lib/collect/package-repository.ts`, and check this first when `collect:github` warns `GitHub stars dropped` (a package with more than 1,000 stars would lose more than half of them, so its stored values stay). A listed package also loses its npm homepage when that points to the side repository.
- `scripts/lib` is grouped by domain: `ai/`, `collect/`, `discovery/`. A module used by more than one domain and owned by none stays at the root. `discovery/` may import from `ai/`; no other import crosses domains.
- Workflow scripts must be portable across macOS/BSD and Linux. Avoid GNU-only CLI flags such as `grep -P`; prefer Node for structured extraction, and do not hardcode generated chunk filenames like `sitemap-0.xml`.

## AI Content Rules

- Default generation model is `openai/gpt-6-luna` at reasoning effort `none` via OpenRouter. The effort must stay explicit. Do not switch generation models from intuition, provider marketing, or a single sample.
- Before accepting any AI prompt/model change, run a fixed-sample live regression with an explicit cost cap: `pnpm test -- --name ai-bakeoff --manual -- --yes --max-cost=<cap>`.
- The default mode is `--mode=generation`. It tests the prompts that the nightly uses. Any other mode except `classification` exits with an error before any model call.
- The nightly and the bakeoff send the same prompts: `getPackageData` adds a cleaned README and the first JS or TS code example per package, 3,000 characters together, fetched at run time and once per package and version. When the npm README gives under 600 characters of prose, the text comes from the README of the GitHub repository and the prompt says so.
- Source rule: a text builds on the README and the other package data in the prompt, plus widely known, version-independent facts the model is certain of. On conflict the README and the rest of the prompt win.
- The bakeoff makes the same single correction call as the nightly when validation fails. The call repeats the prompt and adds the rejected response and its violations. Its cost counts towards `--max-cost`, and a `SKIP correction` line shows when the cap prevents it. The summary shows first-try and final passes.
- `--out=<file>` writes texts, violations, tokens and the rendered prompts as JSON and never overwrites a file. Unknown arguments exit with an error before any model call.
- Add `--mode=classification` to test discovery category classification on 30 fixed samples (20 fitting and 10 wrong categories). The summary splits results into fitting, wrong, JSON failures and `finish=length` truncations.
- Compare both quality and spend: verdict word count, criteria count, package bullets, category overview length, metric validation, JSON reliability, empty responses, and estimated/actual cost.
- Current model decision from 2026-10-21: switch generation to `openai/gpt-6-luna` at reasoning effort `none`. `google/gemini-2.5-flash-lite` now gets 429s from OpenRouter's shared Google AI Studio pool (`limit_source: upstream_provider_shared_pool`), which devpick cannot fix. Results: `docs/research/generation-model-bakeoff-2026-10-21.md`.
- Effort and source rule decision from 2026-12-24: keep effort `none`. In a blind review of 34 texts per effort, `medium` had 13 faulty texts and `none` had 11. Results: `docs/research/source-rule-and-effort-bakeoff-2026-12-24.md`.
- A comparison rule that does not count single features as a reason to pick a package was tested on 2026-12-24 and gave no gain (12 faulty of 24 with both rules, arguable ones included). Results: same file.
- Classification decision from 2026-10-21: classify discovery candidates with `openai/gpt-6-luna` at reasoning effort `none` and remove the gemini fallback. Luna passed 30/30; gemini answered 15/15 correctly but got 429s on the other 15. Results: `docs/research/classification-model-bakeoff-2026-10-21.md`.
- Text length follows the source. A prompt asks for more than the validator minimum: verdict 150-350 words (minimum 120), 3-8 criteria (3-10), summary 90-220 words (70), 3-5 bullets per list (2-6), overview 100-180 words (80). Change the prompt and `scripts/lib/ai/ai-content-shape.ts` together.
- Generated text never mentions its source or missing information, and never states download, star, fork or issue counts, a package size or a package version. The metadata in the prompts leaves these numbers out, a README can still hold them, and `rejectSourceLeaks` rejects them at generation time. A criterion that fails this check is dropped when at least three others remain. The nightly `audit:comparisons` does not run this check on stored rows.
- Silence is not absence: a text says that a package lacks something only when the source says so. Criteria hold only `a` and `b`; the AI names no winner.
- The prompt shows the npm deprecation message and the GitHub archived flag. When a flag misleads (a project moved off GitHub), correct it with a `context` note in `data/ai-overrides.json` and add the package to `MOVED_OFF_GITHUB` in `src/lib/status.ts`. Notes hold facts from official docs, without sizes, versions or marketing. A note under `packages` goes into every text about the package, and a feature that only one side names reads like a difference. Such a note therefore says what the package is. It names single features in two cases only: the README says too little to describe the package, or a text denied a feature that the package has. When a text sells a shared feature as a difference, add a note under `comparisons` for that pair and describe both packages together ("Both X and Y have ...").
- A comparison or package text is rewritten when a package gets a new major version (the second number for `0.x`), when the model changes, when a package is deprecated and the text does not say so, or after 90 days. Age rewrites at most 30 texts per run, oldest first. Category overviews are rewritten after 30 days. A changed prompt or note rewrites nothing: set `ai_model` of the row to `NULL`, and the next nightly writes it again. Rules: `scripts/lib/ai/ai-staleness.ts`.
- For prompt-injection hardening, prefer metadata sanitization plus generation-time content-shape validation/retry over broad prompt rewrites. Broad warnings changed output quality in live tests.

## Test Rules

- `package.json` exposes only `test`, `test:list`, and `test:ci` for local assertion scripts.
- Add new assertion scripts under `scripts/tests/*.test.ts` or `scripts/tests/*.test.tsx`, then register them in `scripts/run-tests.ts` with a stable name and tags.
- Test a React component by what it does: mount it with `scripts/tests/dom.ts` (happy-dom) and send key, mouse and touch events. Do not match its source text or class names.
- Keep live/cost-bearing tests manual. Run them explicitly with `--manual`, and pass test-specific args after the second `--`.
- CI pipeline fixes are not verified by a green run alone. Re-run the affected workflow manually and inspect logs with explicit negative filters for warnings and known failure strings such as `[WARN]`, `##[warning]`, `##[error]`, `HTTP 429`, `HTTP 403`, and `HTTP 404`. `gh run view --log` renders `::warning title=...::` annotations as `##[warning]`, so a `::warning::` filter misses them.

## Deploy Rules

- Run `pnpm deploy:site` for Cloudflare Pages deploys. It first runs `verify:catalog` (at least 90% of the catalog has a page) and `verify:markdown`. It must run from the repo root and deploys `dist` to the `main` branch with `--commit-dirty=true`.
- Run `pnpm deploy:mcp` for the MCP Worker deploy. It delegates to `workers/mcp` and deploys `devpick-mcp` to the Worker custom domain `dp-mcp.arasmehmet.com`.
- A host under arasmehmet.com must be a single label (e.g. `dp-mcp`); free Universal SSL does not cover two-level hosts like `mcp.dp.arasmehmet.com`.
- Run `pnpm deploy:all` only when both the Pages site and MCP Worker changed; it runs site deploy first, then MCP deploy.
- Never run Pages deploy through `pnpm --filter @devpick/mcp exec wrangler` or from `workers/mcp`. That makes Wrangler inspect `workers/mcp/wrangler.toml` as if it were Pages config and creates misleading Pages config warnings.
- GitHub Actions Pages deploy must run `pnpm deploy:site`, not `cloudflare/wrangler-action` with a separate `wranglerVersion`. The action can try to install a mismatched Wrangler through pnpm and fail workspace root checks.
- Weekly discovery must authenticate GitHub API metadata calls with the built-in `github.token` mapped to `GITHUB_TOKEN`; unauthenticated calls can pass tests and still produce production 403 warnings.
- Weekly discovery public API calls must keep explicit throttling and final-failure annotations. Expected missing GitHub repositories may be skipped silently, but rate-limit and server errors must remain visible in logs and Step Summary output.
- Use `https://dp.arasmehmet.com` and `https://dp-mcp.arasmehmet.com` for production smoke checks. Do not rely on `*.pages.dev` as the user-facing verification target.
