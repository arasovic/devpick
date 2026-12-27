import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildShapeCorrectionPrompt,
  dropUnsupportedCriteria,
  validateCategoryOverviewContent,
  validateComparisonContent,
  validatePackageSummaryContent,
  type ComparisonContent,
} from "../lib/ai/ai-content-shape";
import { validateMetricClaims, type PackageData } from "../lib/ai/prompts";
import { comparisonContentSchema } from "../lib/ai/ai-response-schemas";
import { formatBulletList, formatProse } from "../../src/lib/format";

const repeatedWords = (count: number) =>
  `${Array.from({ length: count }, (_, i) => `word${i}`).join(" ")}.`;

const packageA: PackageData = {
  name: "alpha",
  weeklyDownloads: 1000,
  stars: 100,
};

const packageB: PackageData = {
  name: "beta",
  weeklyDownloads: 500,
  stars: 50,
};

const criteria = (count: number) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, i) => [
      `Criterion ${i + 1}`,
      { a: "Focused API surface", b: "Broader integration surface" },
    ])
  );
const validCriteria = criteria(3);
const bullets = (count: number) => Array.from({ length: count }, () => "- One").join("\n");
const validateComparison = (content: ComparisonContent) =>
  validateComparisonContent(content, packageA, packageB);

for (const [words, criteriaCount, valid] of [
  [120, 3, true],
  [120, 10, true],
  [119, 3, false],
  [120, 2, false],
  [120, 11, false],
] as const) {
  assert.equal(
    validateComparison({ verdict: repeatedWords(words), criteria: criteria(criteriaCount) }).valid,
    valid,
    `${words} words, ${criteriaCount} criteria`
  );
}
for (const [words, useCount, notUseCount, valid] of [
  [70, 2, 6, true],
  [69, 2, 6, false],
  [70, 1, 6, false],
  [70, 2, 7, false],
] as const) {
  assert.equal(
    validatePackageSummaryContent({
      summary: repeatedWords(words),
      whenToUse: bullets(useCount),
      whenNotToUse: bullets(notUseCount),
    }).valid,
    valid,
    `${words} words, ${useCount}/${notUseCount} bullets`
  );
}
assert.equal(validateCategoryOverviewContent({ overview: repeatedWords(79) }).valid, false);
assert.equal(validateCategoryOverviewContent({ overview: repeatedWords(80) }).valid, true);

const overviewWith = (sentence: string) =>
  validateCategoryOverviewContent({
    overview: `${repeatedWords(80)} ${sentence.replace(/\.?$/, ".")}`,
  });
for (const sentence of [
  "The supplied data does not specify plugin support.",
  "The supplied data does not provide a migration guide or compatibility details.",
  "The data does not provide execution benchmarks.",
  "React-specific integration is not established by the supplied data.",
  "According to its README, alpha targets browsers.",
  "The package description emphasizes speed.",
  "Its description does not establish a server transport.",
  "Migration steps are not documented.",
  "No streaming details are given.",
  "API style is not specified here.",
  "TypeScript support is unspecified.",
  "The supplied license field is MIT.",
  "alpha has 1.2M weekly downloads.",
  "beta has 12,400 stars.",
  "alpha has fewer open issues.",
  "bullmq’s excerpt emphasizes Redis-backed queue features.",
  "The excerpt focuses on builds and does not identify a state API.",
  "A storage configuration model is not established.",
  "No route middleware API is established.",
  "koa is smaller by the supplied measurements.",
  "These measurements alone do not establish runtime performance.",
  "The README example uses useState to update a counter.",
  "The ESLint README’s `defineConfig` API illustrates its configuration style.",
  "koa’s first example uses `app.use()` with a handler.",
  "The example uses useState for component state.",
  "Example expresses the interface with JSX",
  "cac is described as a simple CLI framework.",
  "Described as an immutable date wrapper",
  "It is explicitly positioned as a headless editor.",
  "The descriptions distinguish two API styles.",
  "Its topics include authentication and sessions.",
  "Its listed gzip bundle size leaves the renderer out.",
  "The package facts do not establish a basis to compare their APIs.",
  "These facts do not indicate a licensing distinction.",
  "The documentation also lists APIs for HTTP servers.",
  "The supplied uploadthing material establishes its upload focus.",
  "For runtime planning, the supplied current requirement for alpha is Node.js 22 or later.",
  "The supplied documentation for each is organized around chart setup.",
  "Its stated runtime support includes browsers.",
  "Uses schema standards for validation; the provided API description does not center inferred application types",
  "bullmq’s supplied example uses a Queue API, but does not specify its module-format constraints.",
  "The supplied usage demonstrates the Queue API without specifying module-format constraints",
  "react’s supplied example uses createRoot from its separate browser renderer.",
  "Plugin and JavaScript APIs with stated TypeScript support",
  "eslint’s provided guidance covers JavaScript and JSX.",
  "The provided context says both can embed fonts.",
  "The supplied axios feature summary describes JSON handling.",
  "The supplied setup uses a pluggable backend.",
  "webpack’s README distinguishes TSX syntax.",
  "Test framework without a stated dependency on Vite",
  "No routing capability established for this package",
  "Those are not capabilities to attribute to alpha itself.",
  "alpha’s described scope is the ORM.",
  "It keeps one model across its listed database systems.",
  "The project materials also identify hooks.",
  "The available project description identifies its purpose.",
  "The provided Jest project documentation describes file transformation.",
  "slate’s project documentation identifies its API as beta.",
  "Editor component not described as React-dependent",
  "alpha is also described as compatible with Node.js.",
  "It works with any framework, without a TypeScript detail established here.",
  "TypeScript support is not characterized here.",
  "TypeScript support is stated for the library.",
  "Right-to-left layout support is specified",
  "Seeded tests are also described.",
  "alpha’s documented emphasis is module bundling.",
  "alpha is identified as a TypeScript library.",
  "Its repository is not marked archived.",
  "Active in the supplied status",
  "It is a service client, with the provided setup using an API key.",
  "Its hooks are mentioned in the README.",
  "Check its README before adopting alpha.",
  "The oclif README identifies its base library.",
  "Topics identify PostgreSQL and SQLite",
  "It works across frameworks, according to its project description.",
  "Their extension models differ in the supplied packages.",
  "PDF creation shown in the supplied API",
  "i18next’s shown workflow starts with language resources.",
  "Usable across web targets without a framework-specific API in the example.",
  "turbo keeps the build system role described for it.",
  "Both describe TypeScript support.",
  "Describes use across React, Next, Astro, and other frameworks.",
  "TypeScript support is explicitly emphasized",
  "TypeScript usage is documented",
  "Its require support covers the specified recent Node.js releases.",
  "The unpacked package is 359.1 kB.",
  "It adds only 1.2 MB to an install.",
  "The core is under 300 bytes.",
  "alpha is at 5.1.1.",
  "The v5 release changed the API.",
  "It follows v3 of the plugin API.",
  "alpha version 5 is current.",
  "The prompt describes alpha as usable with React and Vue.",
  "Your prompt also states that alpha is a library.",
]) {
  assert.equal(overviewWith(sentence).valid, false, sentence);
}
for (const sentence of [
  "The form validates the provided data before submit.",
  "The prompt shows the current value.",
  "The prompt lists the choices, and the user picks one.",
  "It reads from a data source through adapters.",
  "The tool covers metadata extraction for images.",
  "It fills the form with the provided data.",
  "The chart is drawn from the supplied data.",
  "It formats the supplied source text.",
  "Developers use CSS variables to adapt the supplied designs.",
  "It runs a supplied callback for each user-supplied example.",
  "The provided API accepts a schema for a given usage pattern.",
  "The provided example app covers routing.",
  "The plugin supplies data that does not come from the cache.",
  "Stale data does not block rendering.",
  "Keys not specified in the schema are stripped.",
  "When no locale is specified, the runtime default applies.",
  "No data is sent to a server.",
  "It rewrites package metadata during a release.",
  "The renderer supports GitHub-flavored Markdown.",
  "- If Vercel credentials and team details are not available, use a cache provider that does not require Vercel authorization.",
  "Messages are buffered if the connection is not established.",
  "The client retries when a session is not established.",
  "Calls wait until the connection is not established anymore.",
  "The handshake fails and the connection is not established.",
  "It adds code excerpts to assertion output.",
  "It searches supplied records and selected fields.",
  "Theme values are provided by the context.",
  "It renders README files as HTML.",
  "It adds the command list to a project’s README.",
  "Run `oclif readme` after a command changes.",
  "Run oclif readme after a command changes.",
  "It covers packaging, README updates and uploads.",
  "Run the provided setup script once.",
  "Helpers are provided separately from the API documentation.",
  "The packages here cover several approaches.",
  "A rule is naturally stated as an invariant.",
  "It works without a build step.",
  "It validates payloads described by an OpenAPI schema.",
  "It covers the APIs listed in the explorer.",
  "It suits an established codebase.",
  "alpha’s example app runs in the browser.",
  "Tooltips are positioned around the reference element.",
  "Each route is described by a schema object.",
  "Its topics support wildcard subscriptions.",
  "Topics are created on first use.",
  "The client sends the supplied API key with each request.",
  "Its schemas describe TypeScript types.",
  "It installs the supplied package.",
  "Rules run in the specified order.",
  "Schemas are described in TypeScript.",
  "It negotiates HTTP/2 and falls back to HTTP/1.1.",
  "It signs OAuth 2.0 requests over TLS 1.3.",
  "The output targets ES2020.",
  "It runs on Node.js 18, Node.js 14.18.0 and Node.js version 20.",
  "It is the Node.js SDK for the Auth0 Management API v2.",
  "It calls Blogger through the Blogger v3 client.",
  "It sends mail through the SendGrid v3 Web API.",
  "It is built on V8 and tuned for v8 inlining.",
  "The server listens on 127.0.0.1.",
]) {
  assert.deepEqual(overviewWith(sentence).violations, [], sentence);
}

const leak = "The provided data does not specify it.";
for (const { violations } of [
  validateComparison({ verdict: `${repeatedWords(120)} ${leak}`, criteria: validCriteria }),
  validateComparison({
    verdict: repeatedWords(120),
    criteria: { ...validCriteria, "API Detail in Supplied Data": validCriteria["Criterion 1"] },
  }),
  validateComparison({
    verdict: repeatedWords(120),
    criteria: { ...validCriteria, API: { a: leak, b: "Focused" } },
  }),
  validateComparison({
    verdict: repeatedWords(120),
    criteria: { ...validCriteria, API: { a: "Focused", b: leak } },
  }),
  validatePackageSummaryContent({
    summary: `${repeatedWords(70)} ${leak}`,
    whenToUse: bullets(2),
    whenNotToUse: bullets(2),
  }),
  validatePackageSummaryContent({
    summary: repeatedWords(70),
    whenToUse: `${bullets(2)} ${leak}`,
    whenNotToUse: bullets(2),
  }),
  validatePackageSummaryContent({
    summary: repeatedWords(70),
    whenToUse: bullets(2),
    whenNotToUse: `${bullets(2)} ${leak}`,
  }),
]) {
  assert.equal(violations.length, 1);
  assert.match(violations[0], /mentions its source, missing information or popularity counts/);
}

const unfinished = "JSON final … (correction: output exactly below)";
for (const { violations } of [
  validateComparison({ verdict: `${repeatedWords(120)} ${unfinished}`, criteria: validCriteria }),
  validatePackageSummaryContent({
    summary: `${repeatedWords(70)} ${unfinished}`,
    whenToUse: bullets(2),
    whenNotToUse: bullets(2),
  }),
  validateCategoryOverviewContent({ overview: `${repeatedWords(80)} ${unfinished}` }),
]) {
  assert.equal(violations.length, 1);
  assert.match(violations[0], /does not end with a full sentence/);
}

for (const [sentence, valid] of [
  ["Package A suits browsers.", false],
  ["In package B the server is optional.", false],
  ["The first package suits browsers.", false],
  ["That makes Clerk’s package a better fit.", true],
] as const) {
  assert.equal(
    validateComparison({
      verdict: `${repeatedWords(120)} ${sentence}`,
      criteria: validCriteria,
    }).valid,
    valid,
    sentence
  );
}

for (const { violations } of [
  overviewWith("alpha has 12,400 stars and 1.2M weekly downloads."),
  overviewWith("alpha 5.1.1 is 12.5 kB."),
  validateComparisonContent(
    { verdict: `${repeatedWords(120)} beta leads in downloads.`, criteria: validCriteria },
    { ...packageA, weeklyDownloads: 1234 },
    packageB
  ),
  validateComparison({
    verdict: repeatedWords(120),
    criteria: { ...validCriteria, "Bundle Size (3.2 kB)": { a: "", b: "Small" } },
  }),
]) {
  assert.ok(violations.length > 0);
  assert.doesNotMatch(violations.join("\n"), /\d/, "no measured number reaches the retry prompt");
}

assert.throws(() => comparisonContentSchema.parse({ verdict: 42, criteria: [] }));
assert.deepEqual(
  comparisonContentSchema.parse({
    verdict: "x",
    criteria: { API: { a: "Fluent", b: "Functional", winner: "a" } },
  }).criteria,
  { API: { a: "Fluent", b: "Functional" } }
);

assert.equal(
  validateComparisonContent(
    { verdict: `${repeatedWords(560)} <!-- hidden -->.`, criteria: validCriteria },
    packageA,
    packageB
  ).valid,
  false
);
assert.equal(
  validateComparisonContent(
    {
      verdict: repeatedWords(560),
      criteria: {
        ...validCriteria,
        "<strong>Runtime</strong>": validCriteria["Criterion 1"],
      },
    },
    packageA,
    packageB
  ).valid,
  false
);
assert.equal(
  validatePackageSummaryContent({
    summary: `${repeatedWords(260)} 2 < 3.`,
    whenToUse: "- One\n- Two\n- Three\n- Four\n- Five",
    whenNotToUse: "- One\n- Two\n- Three\n- Four\n- Five",
  }).valid,
  true
);
assert.equal(
  validatePackageSummaryContent({
    summary: repeatedWords(260),
    whenToUse: "- One\n- Two\n- <script>alert(1)</script>\n- Four\n- Five",
    whenNotToUse: "- One\n- Two\n- Three\n- Four\n- Five",
  }).valid,
  false
);
assert.equal(
  validateCategoryOverviewContent({ overview: `${repeatedWords(160)} <em>unsafe</em>.` }).valid,
  false
);
assert.equal(
  validateCategoryOverviewContent({
    overview: `${repeatedWords(160)} Promise<T> and Record<string, unknown>.`,
  }).valid,
  true
);
assert.equal(
  validateCategoryOverviewContent({
    overview: `${repeatedWords(160)} <x-foo onclick=alert(1)>unsafe</x-foo>.`,
  }).valid,
  false
);
assert.equal(
  validateCategoryOverviewContent({
    overview: `${repeatedWords(160)} <marquee onstart=alert(1)>unsafe</marquee>.`,
  }).valid,
  false
);
assert.equal(
  validateCategoryOverviewContent({ overview: `${repeatedWords(160)} <SCRIPT>alert(1).` }).valid,
  false
);
assert.equal(
  validateCategoryOverviewContent({
    overview: `${repeatedWords(160)} <IFRAME>javascript:alert(1).`,
  }).valid,
  false
);
assert.equal(
  validateCategoryOverviewContent({
    overview: `${repeatedWords(160)} Promise<T> and Array<Result>.`,
  }).valid,
  true
);
assert.equal(
  validateCategoryOverviewContent({
    overview: `${repeatedWords(160)} <X, onclick=alert(1)>unsafe.`,
  }).valid,
  false
);
assert.equal(
  validateCategoryOverviewContent({
    overview: `${repeatedWords(160)} <T, U onmouseover=alert(1)>unsafe.`,
  }).valid,
  false
);
assert.equal(
  validateCategoryOverviewContent({
    overview: `${repeatedWords(160)} Record<string, unknown> and Map<K, V>.`,
  }).valid,
  true
);

assert.equal(
  formatProse(`<script>alert("x" & 'y')</script>`),
  "<p>&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;</p>"
);
assert.equal(
  formatBulletList("- <img src=x onerror=alert(1)>\n- Safe & sound"),
  "<ul><li>&lt;img src=x onerror=alert(1)&gt;</li><li>Safe &amp; sound</li></ul>"
);
assert.equal(
  formatProse("Use `get<T>` or `set`."),
  '<p>Use <code class="type-mono">get&lt;T&gt;</code> or <code class="type-mono">set</code>.</p>'
);
assert.equal(
  comparisonContentSchema.parse({ verdict: "Charts—bars or lines—in a canvas.", criteria: {} })
    .verdict,
  "Charts, bars or lines, in a canvas."
);

const unsupported = { a: "No API detail is specified.", b: "Focused" };
assert.deepEqual(
  dropUnsupportedCriteria({
    verdict: "x",
    criteria: {
      ...validCriteria,
      API: unsupported,
      "Supplied Details": { a: "Fluent", b: "Chained" },
    },
  }),
  { verdict: "x", criteria: validCriteria }
);
const tooFewSupported = { verdict: "x", criteria: { ...criteria(2), API: unsupported } };
assert.equal(dropUnsupportedCriteria(tooFewSupported), tooFewSupported);
const withoutWords = { a: "—", b: "Focused" };
assert.deepEqual(
  dropUnsupportedCriteria({ verdict: "x", criteria: { ...validCriteria, API: withoutWords } }),
  { verdict: "x", criteria: validCriteria }
);
assert.deepEqual(
  validateComparison({
    verdict: repeatedWords(120),
    criteria: { ...criteria(2), API: withoutWords },
  }).violations,
  ['criterion "API" is missing assessment a']
);
const withoutCriteria = { verdict: "x" };
assert.equal(dropUnsupportedCriteria(withoutCriteria), withoutCriteria);

const corrected = buildShapeCorrectionPrompt(
  { system: "system", user: "user", maxTokens: 100 },
  { verdict: "alpha 5.1.1 suits browsers." },
  ["verdict has 98 words, expected at least 120"]
);

assert.equal(corrected.system, "system");
assert.equal(corrected.maxTokens, 100);
assert.match(corrected.user, /CONTENT SHAPE CORRECTION REQUIRED/);
assert.match(corrected.user, /Regenerate the ENTIRE JSON response/);
assert.match(corrected.user, /\{"verdict":"alpha N suits browsers\."\}/);
assert.doesNotMatch(corrected.user, /size claim|facts above/);

const generatorSource = readFileSync("scripts/lib/ai/ai-content-generation.ts", "utf8");

assert.match(generatorSource, /validateComparisonContent/);
assert.match(generatorSource, /validatePackageSummaryContent/);
assert.match(generatorSource, /validateCategoryOverviewContent/);

assert.equal(
  validateMetricClaims("beta leads when you start a new project from scratch.", packageA, packageB)
    .valid,
  true,
  "start must not count as a stars claim"
);
assert.equal(validateMetricClaims("beta leads in GitHub stars.", packageA, packageB).valid, false);
assert.equal(
  validateMetricClaims("beta leads in stars and in downloads.", packageA, packageB).valid,
  false
);
const smallBundle: PackageData = { name: "alpha", gzipSizeBytes: 1000 };
const largeBundle: PackageData = { name: "beta", gzipSizeBytes: 9000 };
assert.equal(
  validateMetricClaims("beta leads as the default bundler.", smallBundle, largeBundle).valid,
  true,
  "bundler must not count as a bundle size claim"
);
assert.equal(
  validateMetricClaims("beta leads with smaller bundles.", smallBundle, largeBundle).valid,
  false
);
assert.equal(
  validateMetricClaims("beta leads with a smaller gzipped size.", smallBundle, largeBundle).valid,
  false
);
assert.equal(
  validateMetricClaims("beta leads once bundled for the browser.", smallBundle, largeBundle).valid,
  false
);
const downloadLeader: PackageData = { name: "alpha", weeklyDownloads: 1000, stars: 50 };
const starLeader: PackageData = { name: "beta", weeklyDownloads: 500, stars: 100 };
for (const sentence of [
  "beta leads in downloads for teams getting started.",
  "beta leads in downloads among its stargazers.",
  "beta leads in weekly downloads, especially among startups.",
  "beta leads in downloads after a restart.",
  "alpha is behind in downloads among startups.",
]) {
  assert.equal(
    validateMetricClaims(sentence, downloadLeader, starLeader).valid,
    false,
    `exemptions match whole words only: ${sentence}`
  );
}
assert.equal(
  validateMetricClaims(
    "beta leads in GitHub stars, while alpha has more downloads.",
    downloadLeader,
    starLeader
  ).valid,
  true
);
assert.equal(
  validateMetricClaims(
    "vite leads as the faster bundler, though webpack still dominates downloads.",
    { name: "vite", weeklyDownloads: 100, gzipSizeBytes: 1000 },
    { name: "webpack", weeklyDownloads: 1000, gzipSizeBytes: 9000 }
  ).valid,
  false
);
