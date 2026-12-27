# devpick

devpick compares npm packages side by side with nightly data from npm and GitHub, bundle sizes and an AI-written verdict.

- Website: https://dp.arasmehmet.com
- MCP endpoint: https://dp-mcp.arasmehmet.com/mcp

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/comparison-dark.png">
  <img src="docs/images/comparison-light.png" alt="The devpick page that compares axios and ky, with weekly downloads, GitHub stars, bundle size and version for each package.">
</picture>

## How it works

A GitHub Actions job runs every night. It collects data for about 240 packages, writes the AI texts that are new or out of date, builds the whole site and deploys it. The MCP server is a separate Worker that reads the same database.

```mermaid
flowchart LR
  sources["npm, GitHub and bundle size APIs"] --> job
  model["AI model through OpenRouter"] --> job

  subgraph job["Nightly job on GitHub Actions"]
    direction TB
    collect["1. Collect data"] --> texts["2. Write and check AI texts"]
    texts --> build["3. Build static pages"]
    build --> deploy["4. Check and deploy"]
  end

  job <--> db[("Neon<br/>PostgreSQL")]
  job --> pages["Cloudflare Pages: HTML and Markdown"]
  db --> worker["MCP Worker: five read-only tools"]
```

The site uses Astro, React islands, Tailwind CSS and Drizzle ORM. The code is TypeScript.

- Pages are static. [`build-data.ts`](src/lib/build-data.ts) reads the database during the build, and a page view runs no query.
- AI texts are checked before they are saved. [`ai-content-shape.ts`](scripts/lib/ai/ai-content-shape.ts) rejects broken output and texts that state download counts, sizes or versions, because those numbers change.
- Inline scripts need an entry in [`security-headers.ts`](functions/lib/security-headers.ts). The build stops when it finds one that is not listed.
- [`verify-catalog-pages.ts`](scripts/verify-catalog-pages.ts) stops a deploy when more than 10% of the packages have no page.

More about the architecture is in [`docs/development.md`](docs/development.md#architecture).

## Known limits

- **AI texts can be wrong.** No automatic check confirms their facts. Read the official docs before you choose a package.
- **Data can be one day old.** The site changes only with the nightly job.
- **Bundle sizes are estimates.** They come from Bundlephobia or bundlejs, or from a local esbuild run when both have no current answer.
- **The catalog is small.** It has about 240 packages in 45 categories, and it compares only packages of the same category.

## Run it with sample data

You need Node.js 22 (22.23.4 or newer) and pnpm. You do not need a database or a key.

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

## Markdown pages

Every content page is also available as Markdown at the same address.

```bash
curl -H "Accept: text/markdown" https://dp.arasmehmet.com/axios-vs-ky
```

## License

[MIT](LICENSE)

The Recursive fonts in `public/fonts/` and `src/assets/fonts/` are licensed under the [SIL Open Font License 1.1](public/fonts/OFL.txt).
