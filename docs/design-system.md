# devpick design system

Reference for the visual system. `AGENTS.md` holds the enforceable rules ("Design System Discipline"); this document gives the detail behind them. Tokens live in `src/styles/global.css`, primitives in `src/components/primitives/`.

## 1. Principles

- **Telemetry discipline applied to npm data.** Dense per-package rows, monospace numerics, side-by-side panels, 1px rules instead of bordered cards, and a scarlet-rule verdict block.
- **Native vocabulary.** The atmosphere is visual only. Copy stays inside npm and GitHub terms (section 2).
- **One type family.** Recursive, a variable font with weight, `CASL` (casual) and `MONO` (monospace) axes.
- **Closed palette.** A coal/bone (dark) or lab/ink (light) ground plus three semantic accents.
- **Six rules** (section 11) keep the system from drifting back to generic card, callout and blur patterns.
- **No combined cross-package values.** Users want the delta between two packages, not the sum.

---

## 2. Brand voice and language

### 2.1 Permitted vocabulary

`package`, `category`, `comparison`, `verdict`, `downloads / week`, `stars`, `bundle`, `version`, `published`, `latest`, `active`, `stale`, `deprecated`, `recommended use`, `see also`.

### 2.2 Forbidden jargon

- "vehicle", "sector", "mission", "flight director", "ground control", "orbit", "telemetry feed" in user-facing copy.
- Callsigns such as `DPK-26` or `005.74 / R31R`.
- A `LIVE` status badge. Use `ACTIVE`, which mirrors npm's own `deprecated` vocabulary.

Component names such as `TelemetryLine` are internal and may keep the word "telemetry"; user-facing labels may not.

### 2.3 Punctuation

No em-dash in user-facing copy. Use `·`, `;`, `.`, or rephrase. This applies to headings, microcopy, button labels, OG copy and AI prompts that produce user-facing text.

---

## 3. Typography

### 3.1 Family

Recursive, self-hosted as `public/fonts/Recursive.woff2` (Latin subset, weight 300-900, `CASL` 0-1, `MONO` 0-1). No third-party font request at runtime. `--font-sans` and `--font-mono` both resolve to Recursive and differ only in the `MONO` axis; size-matched fallback `@font-face` rules limit layout shift.

### 3.2 Styles

Each style is a utility class in `src/styles/global.css`.

| Class                  | Variation settings                                    | Use                                              |
| ---------------------- | ----------------------------------------------------- | ------------------------------------------------ |
| `type-display`         | `CASL=0.5, wght=700, MONO=0`                          | Page titles, comparison headlines, package names |
| `type-display-italic`  | `CASL=0.7, wght=400, MONO=0`, italic                  | The `vs.` token                                  |
| `type-body`            | `CASL=0, wght=400, MONO=0`                            | Prose, descriptions, ledes                       |
| `type-mono`            | `CASL=0, wght=400, MONO=1`                            | Numerics, dates, version strings                 |
| `type-mono-strong`     | `CASL=0, wght=500, MONO=1`                            | Emphasized numerics, stat values, badges         |
| `type-eyebrow`         | mono 500, 10.5px, `0.18em` tracking, uppercase, amber | Section labels (`CATEGORY`, `POPULAR PACKAGES`)  |
| `type-eyebrow-scarlet` | same as eyebrow, scarlet                              | `VERDICT`, `ERROR · 404`                         |

### 3.3 The `vs.` token

In comparison headlines the `vs` token is italic scarlet (`type-display-italic text-scarlet`). It recurs in `ComparisonRow`, the search dropdown and the favicon, so it works as a small identity element.

### 3.4 Sizes

Pages set sizes as explicit Tailwind pixel values. Typical values in use:

| Level         | Size    | Style              |
| ------------- | ------- | ------------------ |
| Page headline | 36-42px | `type-display`     |
| Verdict body  | 16.5px  | `type-body`        |
| Reading text  | 14-15px | `type-body`        |
| Stat value    | 14px    | `type-mono-strong` |
| Row stat      | 11.5px  | `type-mono-strong` |
| Eyebrow       | 10.5px  | `type-eyebrow`     |
| Status badge  | 9.5px   | `type-mono-strong` |

If a new component seems to need a different size, re-check the hierarchy first.

### 3.5 OG images

OG images are rendered with Satori from `src/lib/og.ts` and `src/lib/og-templates.tsx`. They load only the four TTFs in `src/assets/fonts/` (`Recursive-SansMedium`, `Recursive-SansBold`, `Recursive-MonoMedium`, `Recursive-MonoBold`) and reference them as "Recursive Sans" and "Recursive Mono".

---

## 4. Color

### 4.1 Tokens

Defined in the `@theme` block of `src/styles/global.css`.

Light ("lab"):

```
--color-lab:         #f4f1ea  (background)
--color-ink:         #13161a  (foreground)
--color-rule:        rgba(19,22,26,0.18)  (separator lines)
--color-rule-strong: rgba(19,22,26,0.85)  (table header rule, popup border)
--color-mute:        #6e6657  (secondary text)
```

Dark ("coal"):

```
--color-coal:        #13161a  (background)
--color-bone:        #e6dfcd  (foreground)
--color-rule-dark:   #4a4438  (separator lines)
--color-mute-dark:   #857c66  (secondary text)
```

Semantic accents (identical in both modes):

```
--color-amber:   #d97c2e  (info, eyebrow, stale)
--color-scarlet: #c4322c  (verdict rule, deprecated, the vs token)
--color-go:      #7faf6b  (active, positive)
```

Utilities: `text-amber`, `text-scarlet`, `text-go`, `bg-go`, `bg-scarlet`, `border-rule`, `dark:border-rule-dark`, `text-mute`, `dark:text-mute-dark`, `bg-lab`, `dark:bg-coal`, `text-ink`, `dark:text-bone`.

### 4.2 Semantic use

| Color       | Use                                                                                     | Do not use for               |
| ----------- | --------------------------------------------------------------------------------------- | ---------------------------- |
| **amber**   | Eyebrows, category markers, nav separator dot, STALE badge, hover on footer links       | Buttons, CTAs, gradients     |
| **scarlet** | Verdict top rule, DEPRECATED badge, the `vs` token, 404 eyebrow, "when not to use" rule | Hover states, general errors |
| **go**      | ACTIVE badge, positive delta, "when to use" rule                                        | Backgrounds, borders, toasts |

### 4.3 No fourth accent

If a requirement seems to need a fourth color, solve it with typography hierarchy, position or layout first. Extending the palette needs a system-level review.

### 4.4 Charts

`DownloadChart` plots the two packages as separate series: amber for package A and go for package B. Scarlet is not used, so color does not imply a loser.

---

## 5. Layout and spacing

### 5.1 Container width

The single source of truth is the `contentWidth` prop on `<Base>` in `src/layouts/Base.astro`. Nav, main and footer share the same width class.

| Prop       | Max width | Used by                                                                                                |
| ---------- | --------- | ------------------------------------------------------------------------------------------------------ |
| `"wide"`   | 1100px    | Home, `/comparisons`, `/packages`, `/best`, `/best/[category]`, `/pkg/[...name]`, `/[comparison]`, 404 |
| `"narrow"` | 640px     | `/about` (long-form prose)                                                                             |
| `"detail"` | 920px     | Available, currently unused                                                                            |
| `"small"`  | 720px     | Available, currently unused                                                                            |

### 5.2 Grids

- **Comparison panels**: `grid-cols-1` on mobile, `lg:grid-cols-[1fr_1px_1fr]` with a 1px `rule` gutter between the two packages.
- **`TelemetryLine`**: `80px 1fr` on mobile, `140px 1fr` from `sm`.
- **`PackageRow`**: `1fr auto` on mobile, `2fr 1fr 1fr 90px` from `sm` (name and tagline / stat / stat / status).
- **`ComparisonRow`**: `1fr auto` from `sm`, stacked on mobile.

### 5.3 Mobile

Design is mobile-first. Grids collapse to a single column. Row stats and taglines hide below `sm`; the status badge never wraps.

---

## 6. Component primitives

Pages compose these instead of inventing new components. All live in `src/components/primitives/`.

### 6.1 `TelemetryLine`

Key/value row. Props: `label`, `value`, `isLast`. The label uses `type-mono-strong` uppercase at 10.5px with reduced opacity; the value is `type-mono-strong` at 14px, right-aligned. Rows are separated by `border-b border-dotted border-rule dark:border-rule-dark`; `isLast` removes the final rule. There is no delta column.

Used for package detail stats.

### 6.2 `VerdictBlock`

Props: `html`, `eyebrow` (default `VERDICT`), `tone` (`verdict` | `use` | `avoid`).

Structure: 1px rule, eyebrow, body. No box, no left bar, no background tint.

| Tone      | Rule         | Eyebrow                 | Body                    |
| --------- | ------------ | ----------------------- | ----------------------- |
| `verdict` | `bg-scarlet` | `type-eyebrow-scarlet`  | 16.5px, `my-10` wrapper |
| `use`     | `bg-go`      | go-colored mono eyebrow | 14px                    |
| `avoid`   | `bg-scarlet` | `type-eyebrow-scarlet`  | 14px                    |

The `use` and `avoid` tones render the "When to use / When NOT to use" callouts on package pages. Body HTML comes from `formatProse` in `src/lib/format.ts`.

### 6.3 `StatusBadge`

Props: `status`, `popular`. Sealed vocabulary:

| Value        | Color          | Meaning                                             |
| ------------ | -------------- | --------------------------------------------------- |
| `ACTIVE`     | `text-go`      | Default                                             |
| `★ ACTIVE`   | `text-go`      | Active and `popular` (prefix star only for active)  |
| `STALE`      | `text-amber`   | No release in more than 12 months                   |
| `DEPRECATED` | `text-scarlet` | npm `deprecated` field set, or GitHub repo archived |

Mono, 9.5px, `0.12em` tracking. Derive status with `getPackageStatus()` (or `getPackageStatusFromStats()`) in `src/lib/status.ts`, which reads `deprecated`, `archived` and `lastPublished`. New status types need a system-level review.

### 6.4 `PackageRow`

One package in a list. Props: `href`, `name`, `tagline`, `stat1`, `stat2`, `status`, `popular`. Dotted bottom rule, hover tint of `ink/5` (`bone/5` in dark). Tagline and stats are hidden below `sm`.

Used in category hubs, the packages hub and popular-package lists.

### 6.5 `ComparisonRow`

One comparison in a list. Props: `href`, `packageA`, `packageB`, `meta`. Renders `A vs B` with the italic scarlet `vs`; `meta` defaults to a `→` arrow shown at reduced opacity.

### 6.6 `EyebrowLabel`

Section label. Props: `color` (`amber` default, or `scarlet`) and `class`. Renders `type-eyebrow` or `type-eyebrow-scarlet`.

### 6.7 Deltas

There is no delta component. If a comparison shows a delta or ratio between the two packages, write it inline in `type-mono`: `text-go` for positive, `text-scarlet` for negative. Do not render zero deltas.

### 6.8 Patterns not used

| Avoid                                        | Use instead                                        |
| -------------------------------------------- | -------------------------------------------------- |
| Rounded bordered cards with hover borders    | `PackageRow` with a bottom rule                    |
| `border-l-4` callouts with tinted background | `VerdictBlock`                                     |
| Symmetric 3-column stat grid in the hero     | One mono line: packages · comparisons · categories |
| Sticky `backdrop-blur` nav                   | Static nav with `border-b border-rule`             |
| Generic `stone-*` / `zinc-*` muted text      | `text-mute` / `dark:text-mute-dark`                |

---

## 7. Page templates

### 7.1 Home (`/`)

Hero headline, a one-line count of packages, comparisons and categories, and the search trigger. Then sections labeled with eyebrows: `POPULAR CATEGORIES` (with a `SEE ALL · N` link to `/best`), `POPULAR COMPARISONS`, `POPULAR PACKAGES`, and an `ALSO POPULAR` aside. Footer carries category links and `/about`.

### 7.2 Category hub (`/best/[category]`)

`CATEGORY` eyebrow, `type-display` headline, description, a package count line (sorted by weekly downloads), and a package table built from `PackageRow`. A combined downloads figure for the whole category is allowed under rule 1: it would describe the category's footprint in the ecosystem, not a sum across two compared packages.

### 7.3 Categories index (`/best`)

Table of all categories with package count, comparison count and weekly downloads.

### 7.4 Package detail (`/pkg/[...name]`)

Eyebrow with the category, headline, `QUICK INFO` stats as `TelemetryLine` rows, `DOWNLOAD TRENDS`, `ABOUT <NAME>` (prose through `formatProse`), when-to-use and when-not-to-use callouts (`VerdictBlock` tones `use` and `avoid`), and links to related comparisons.

### 7.5 Comparison (`/[comparison]`)

```
COMPARISON · <CATEGORY>
redux vs. zustand
─
Two-column panels (one package per column, 1px rule between)
  per-package stats, optional ratio
─
Download chart (two separate series)
─
Descriptions, two columns
─
Criteria table
─
VERDICT
```

Criteria table: no border on the table, header row with a `rule-strong` bottom rule and eyebrow-style headings, body rows with dotted `rule` separators, no zebra striping or background tints.

The page must not render any cell or line that combines values across both packages (`total downloads`, `combined bundle`). Every metric is per-package, with an optional delta or ratio. The download chart's two separate series are the only shared-axis element.

### 7.6 404

`ERROR · 404` in the scarlet eyebrow, headline, short message, link home, popular comparisons, and the `PackageCatcher` mini-game. `noindex` and no canonical or OG tags.

### 7.7 About, `/comparisons`, `/packages`

About is long-form prose at `narrow` width. The two hubs group entries by category, with the largest categories first. `/comparisons` uses `ComparisonRow`. `/packages` uses plain rows sorted by weekly downloads.

---

## 8. Light and dark mode

- `public/assets/theme-init.js` adds the `dark` class to `<html>` when `localStorage.theme === "dark"`, or when no choice is stored and the system prefers dark. Otherwise the page is light.
- The `#theme-toggle` button in `src/layouts/Base.astro` switches modes. Tailwind's `dark:` variant is bound to the `.dark` class.
- Only the ground and rule colors swap (lab/ink to coal/bone). Accents, typography, spacing, grids and component structure are identical in both modes.
- `theme-color` meta tags in `Base.astro` and `public/site.webmanifest` use `#f4f1ea` (light) and `#13161a` (dark).

---

## 9. Logo and favicon

- **Wordmark**: `devpick` in `type-display`, followed by an amber `·` separator and a mono tagline in the nav. No abbreviated form, no callsign.
- **Favicon**: `public/favicon.svg` is a sharp 32×32 coal square with an italic scarlet `vs.` set in Recursive (`CASL=0.7`). PNG variants (16, 32, 48, apple-touch-icon, android-chrome) live in `public/`. No rounded corners, gradients or abstract icons.

---

## 10. Interactive exceptions

Shadows on static styling stay forbidden. Shadows are allowed only as functional feedback:

- **PackageCatcher** (404 game): catcher glow on catch and shrink states, and the banner pop-up.
- **DownloadChart** tooltip: a floating popup over the chart. Its border uses `border-rule-strong dark:border-bone`.

Retaining a shadow elsewhere needs a documented purpose.

---

## 11. The six rules

Mirrored in `AGENTS.md` under "Design System Discipline".

1. **Side-by-side discipline.** Combined cross-package values are forbidden on comparison pages. Use per-package values, parallel columns, or an explicit ratio or delta. Ecosystem aggregations such as category footprint are permitted because they are not comparisons.
2. **Typography is semantic.** Numbers use `type-mono` or `type-mono-strong`. Headlines use `type-display` (`type-display-italic` for `vs.`). Eyebrows use `type-eyebrow` or `type-eyebrow-scarlet`. Body uses `type-body`. Ask "is this a number, a name, or a label?" and use the matching style; do not mix.
3. **Closed semantic palette.** Three accents only: `text-amber`, `text-scarlet`, `text-go`. A fourth accent signals a hierarchy problem.
4. **1px rules, not borders.** No `rounded-*`, `shadow-*` (gameplay exception, section 10) or `backdrop-blur-*`. Separate components with `border-rule` / `border-rule-dark`, or `border-dotted border-rule` for inner row separators.
5. **Verdict block construction.** Use `<VerdictBlock>` only: 1px rule, eyebrow, body. No left bars, tints or boxes. The two-callout variants use `bg-go` and `bg-scarlet`.
6. **Sealed status vocabulary.** `ACTIVE`, `STALE`, `DEPRECATED`, derived through `getPackageStatus()` in `src/lib/status.ts`. New statuses need system-level review.

### Forbidden Tailwind utilities

The full list is in `AGENTS.md`. In short: `stone-*`, `zinc-*`, `amber-N`, `emerald-*`, `red-N`, `blue-*`, `accent-*` and `surface-*` colors; any `rounded-*`, `shadow-*` (gameplay exception) or `backdrop-blur-*`; `transition-*` and `duration-*`; `font-extrabold`, `tracking-tight` and `font-mono` (use `type-mono`).
