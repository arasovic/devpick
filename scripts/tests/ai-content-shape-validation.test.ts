import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildShapeCorrectionPrompt,
  validateCategoryOverviewContent,
  validateComparisonContent,
  validatePackageSummaryContent,
  type ComparisonContent,
} from "../lib/ai/ai-content-shape";
import { validateMetricClaims, type PackageData } from "../lib/ai/prompts";
import { comparisonContentSchema } from "../lib/ai/ai-response-schemas";
import { formatBulletList, formatProse } from "../../src/lib/format";

const repeatedWords = (count: number) =>
  Array.from({ length: count }, (_, i) => `word${i}`).join(" ");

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
      { a: "Focused API surface", b: "Broader integration surface", winner: "tie" },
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
  validateCategoryOverviewContent({ overview: `${repeatedWords(80)}. ${sentence}` });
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
]) {
  assert.equal(overviewWith(sentence).valid, false, sentence);
}
for (const sentence of [
  "The form validates the provided data before submit.",
  "It reads from a data source through adapters.",
  "The tool covers metadata extraction for images.",
  "It fills the form with the provided data.",
  "The chart is drawn from the supplied data.",
  "The plugin supplies data that does not come from the cache.",
  "Stale data does not block rendering.",
  "Keys not specified in the schema are stripped.",
  "When no locale is specified, the runtime default applies.",
  "No data is sent to a server.",
  "It rewrites package metadata during a release.",
  "The renderer supports GitHub-flavored Markdown.",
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
    criteria: { ...validCriteria, API: { a: leak, b: "Focused", winner: "tie" } },
  }),
  validateComparison({
    verdict: repeatedWords(120),
    criteria: { ...validCriteria, API: { a: "Focused", b: leak, winner: "tie" } },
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

assert.throws(() => comparisonContentSchema.parse({ verdict: 42, criteria: [] }));

assert.equal(
  validateComparisonContent(
    { verdict: `${repeatedWords(560)} <!-- hidden -->`, criteria: validCriteria },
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
    summary: `${repeatedWords(260)} 2 < 3`,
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
  validateCategoryOverviewContent({ overview: `${repeatedWords(160)} <em>unsafe</em>` }).valid,
  false
);
assert.equal(
  validateCategoryOverviewContent({
    overview: `${repeatedWords(160)} Promise<T> and Record<string, unknown>`,
  }).valid,
  true
);
assert.equal(
  validateCategoryOverviewContent({
    overview: `${repeatedWords(160)} <x-foo onclick=alert(1)>unsafe</x-foo>`,
  }).valid,
  false
);
assert.equal(
  validateCategoryOverviewContent({
    overview: `${repeatedWords(160)} <marquee onstart=alert(1)>unsafe</marquee>`,
  }).valid,
  false
);
assert.equal(
  validateCategoryOverviewContent({ overview: `${repeatedWords(160)} <SCRIPT>alert(1)` }).valid,
  false
);
assert.equal(
  validateCategoryOverviewContent({
    overview: `${repeatedWords(160)} <IFRAME>javascript:alert(1)`,
  }).valid,
  false
);
assert.equal(
  validateCategoryOverviewContent({
    overview: `${repeatedWords(160)} Promise<T> and Array<Result>`,
  }).valid,
  true
);
assert.equal(
  validateCategoryOverviewContent({
    overview: `${repeatedWords(160)} <X, onclick=alert(1)>unsafe`,
  }).valid,
  false
);
assert.equal(
  validateCategoryOverviewContent({
    overview: `${repeatedWords(160)} <T, U onmouseover=alert(1)>unsafe`,
  }).valid,
  false
);
assert.equal(
  validateCategoryOverviewContent({
    overview: `${repeatedWords(160)} Record<string, unknown> and Map<K, V>`,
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

const corrected = buildShapeCorrectionPrompt({ system: "system", user: "user", maxTokens: 100 }, [
  "verdict has 98 words, expected at least 120",
]);

assert.equal(corrected.system, "system");
assert.equal(corrected.maxTokens, 100);
assert.match(corrected.user, /CONTENT SHAPE CORRECTION REQUIRED/);
assert.match(corrected.user, /Regenerate the ENTIRE JSON response/);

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
