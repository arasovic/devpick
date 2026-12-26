# devpick

devpick compares npm packages side by side with nightly data from npm and GitHub, bundle sizes and an AI-written verdict.

- Website: https://dp.arasmehmet.com
- MCP endpoint: https://dp-mcp.arasmehmet.com/mcp

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/comparison-dark.png">
  <img src="docs/images/comparison-light.png" alt="The devpick page that compares react and vue, with weekly downloads, GitHub stars, bundle size and version for each package.">
</picture>

## How it works

A GitHub Actions job runs every night. It collects data for about 240 packages, writes the AI texts that are new or out of date, builds the whole site and deploys it. The MCP server is a separate Worker that reads the same database.

```mermaid
flowchart TB
  sources["npm, GitHub and bundle size APIs"]
  model["AI model through OpenRouter"]
  db[("Neon PostgreSQL")]

  subgraph nightly["Nightly job on GitHub Actions"]
    direction LR
    collect["1. Collect data"] --> texts["2. Write and check AI texts"] --> build["3. Build static pages"] --> verify["4. Check and deploy"]
  end

  sources --> collect
  model --> texts
  collect --> db
  texts <--> db
  db --> build
  verify --> pages["Cloudflare Pages<br/>HTML and Markdown"]
  db --> worker["MCP Worker<br/>five read-only tools"]
```

The site uses Astro, React islands, Tailwind CSS and Drizzle ORM. The code is TypeScript.

## Technical decisions

### 1. Static pages, built again every night

- **Problem:** The data changes once a day, but people open pages all the time. A database query for every view adds delay and one more thing that can fail.
- **Choice:** Astro builds every page from the database once per night. A page view gets a file from Cloudflare Pages and runs no database query.
- **Result:** The build step for about 930 pages takes less than a minute. The whole nightly job takes 11 to 16 minutes, and more than half of that is data collection. The deploy comes after all checks, so a failed check leaves the last good version online.
- **Code:** [`nightly-update.yml`](.github/workflows/nightly-update.yml), [`src/lib/build-data.ts`](src/lib/build-data.ts)

### 2. AI texts are checked before they are stored

- **Problem:** A model can return broken output, old numbers or claims that the source does not support.
- **Choice:** The page shows numbers from the database, and a check rejects texts that state download counts, sizes or versions. A rejected text gets another try. If it still fails, it is not stored. The check covers form and numbers, not facts. A prompt or model changes only after a test on fixed samples, and every run has a cost limit.
- **Result:** In the nightly run of 2026-12-26 the check rejected 7 of 29 new texts on the first try. All 29 passed in the end, for $0.02 of a $1.50 limit. A blind review also showed no gain from more model reasoning: 13 of 34 texts had a fault with it and 11 of 34 without it, so it stays off.
- **Code:** [`ai-content-shape.ts`](scripts/lib/ai/ai-content-shape.ts), [`openai.ts`](scripts/lib/ai/openai.ts), [review of 2026-12-24](docs/research/source-rule-and-effort-bakeoff-2026-12-24.md)

### 3. A script list that is kept by hand

- **Problem:** Astro puts small inline scripts into the pages. A security policy that allows all inline scripts also allows an injected one.
- **Choice:** The Content Security Policy lists the hash of each known inline script. A person reads a script before its hash goes into the list. The list is never generated from the build output.
- **Result:** Four hashes cover all of the about 930 pages. The build stops when a page has an unknown inline script, and a test proves it.
- **Code:** [`security-headers.ts`](functions/lib/security-headers.ts), [`verify-inline-scripts.ts`](scripts/verify-inline-scripts.ts), [`csp-inline-scripts.test.ts`](scripts/tests/csp-inline-scripts.test.ts)

### 4. The same content for people and for agents

- **Problem:** An AI agent that reads an HTML page gets mostly markup.
- **Choice:** Every content page also exists as Markdown at the same address. The MCP server gives the same data through five tools.
- **Result:** The comparison of react and vue is 47 kB as HTML and 4 kB as Markdown.
- **Code:** [`functions/_middleware.ts`](functions/_middleware.ts), [`src/lib/markdown/`](src/lib/markdown), [`workers/mcp/`](workers/mcp)

```bash
curl -H "Accept: text/markdown" https://dp.arasmehmet.com/react-vs-vue
```

### 5. A sample build that needs no database

- **Problem:** A new contributor has no access to the database. A build with sample data must also never replace the live site.
- **Choice:** One JSON file replaces the database. The pages and the build code stay the same. The deploy command first counts the package pages and stops when more than 10% of the catalog is missing.
- **Result:** The sample build takes about 15 seconds and runs on every pull request. The deploy check refuses it, because it has 15 of about 240 packages.
- **Code:** [`sample-data.json`](data/sample-data.json), [`verify-catalog-pages.ts`](scripts/verify-catalog-pages.ts), [`ci.yml`](.github/workflows/ci.yml)

## Known limits

- **AI texts can be wrong.** In the [last review](docs/research/source-rule-and-effort-bakeoff-2026-12-24.md) 11 of 34 texts had at least one fault. The most common one: a feature of both packages is described as a difference. The texts were written again after that review, but there is no newer count. Check the official docs before you choose a package.
- **Data can be one day old.** The site changes only with the nightly job.
- **Bundle sizes are estimates.** They come from Bundlephobia or bundlejs, or from a local esbuild run when both have no current answer.
- **The catalog is small.** It has about 240 packages in 45 categories, and it compares only packages of the same category.

## Run it with sample data

You need Node.js 22 and pnpm. You do not need a database or a key.

```bash
pnpm install
pnpm dev:sample      # dev server with 15 packages and 39 comparisons
pnpm build:sample    # full build with the same data, output in dist/
```

Setup with a database, environment variables, tests and deploys are in [`docs/development.md`](docs/development.md).

## MCP server

The server needs no account and no key. All tools are read-only.

| Tool                  | What it returns                                                               |
| --------------------- | ----------------------------------------------------------------------------- |
| `search-packages`     | Packages indexed by devpick, matched by name or description                   |
| `compare-packages`    | Two packages side by side with metrics and the devpick verdict when available |
| `get-package-stats`   | npm, GitHub, bundle, status, and monthly download metrics for one package     |
| `get-trending`        | Trending packages, globally or within one category                            |
| `get-package-details` | Full package profile with metrics, AI guidance, categories, and comparisons   |

Claude Code:

```bash
claude mcp add --transport http devpick https://dp-mcp.arasmehmet.com/mcp
```

Codex:

```bash
codex mcp add devpick --url https://dp-mcp.arasmehmet.com/mcp
```

Commands for local work on the Worker are in [`workers/mcp/README.md`](workers/mcp/README.md).

## License

[MIT](LICENSE)

The Recursive fonts in `public/fonts/` and `src/assets/fonts/` are licensed under the [SIL Open Font License 1.1](public/fonts/OFL.txt).
