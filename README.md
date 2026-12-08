# devpick

SEO-driven, static-first npm package comparison platform. Answers "which one should I use?" in 30 seconds with real data.

**Live:** [dp.arasmehmet.com](https://dp.arasmehmet.com)

## Tech Stack

- **Frontend:** Astro (static output) + React Islands + Tailwind CSS v4
- **Database:** Neon PostgreSQL + Drizzle ORM
- **Hosting:** Cloudflare Pages (static, no adapter)
- **AI:** Gemini 2.5 Flash Lite via OpenRouter (build-time content generation)
- **CI/CD:** GitHub Actions (nightly data collection, weekly discovery, weekly backup)

## Content

- 207 npm packages across 45 categories
- 492 head-to-head comparisons with AI-generated verdicts
- Daily download tracking, GitHub stats, bundle sizes
- OG images for all pages (Satori + resvg)

## Development

```bash
pnpm install
pnpm dev
```

## Build

```bash
pnpm build          # generate:og + astro build
```

Requires `DATABASE_URL` in `.env` pointing to a Neon PostgreSQL database.

## Data Pipeline

```bash
pnpm seed            # seed packages from data/seed-packages.json
pnpm collect:all     # npm + github + bundle data
pnpm generate:ai     # AI content generation (~$0.20)
```

## Automated Workflows

| Workflow               | Schedule         | Purpose                          |
| ---------------------- | ---------------- | -------------------------------- |
| `nightly-update.yml`   | Daily 03:00 UTC  | Data collection + build + deploy |
| `weekly-discovery.yml` | Monday 06:00 UTC | Discover new package candidates  |
| `weekly-backup.yml`    | Sunday 03:00 UTC | pg_dump → Google Drive           |
