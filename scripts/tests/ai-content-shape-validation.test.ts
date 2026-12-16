import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildShapeCorrectionPrompt,
  validateCategoryOverviewContent,
  validateComparisonContent,
  validatePackageSummaryContent,
} from "../lib/ai-content-shape";
import { validateMetricClaims, type PackageData } from "../lib/prompts";
import { comparisonContentSchema } from "../lib/ai-response-schemas";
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

const validCriteria = Object.fromEntries(
  Array.from({ length: 12 }, (_, i) => [
    `Criterion ${i + 1}`,
    { a: "Focused API surface", b: "Broader integration surface", winner: "tie" },
  ])
);

assert.deepEqual(
  validateComparisonContent(
    { verdict: repeatedWords(120), criteria: { Runtime: validCriteria["Criterion 1"] } },
    packageA,
    packageB
  ).valid,
  false
);

assert.deepEqual(
  validateComparisonContent(
    { verdict: repeatedWords(560), criteria: validCriteria },
    packageA,
    packageB
  ).valid,
  true
);

assert.deepEqual(
  validatePackageSummaryContent({
    summary: repeatedWords(120),
    whenToUse: "- One\n- Two\n- Three",
    whenNotToUse: "- One\n- Two\n- Three",
  }).valid,
  false
);

assert.deepEqual(
  validatePackageSummaryContent({
    summary: repeatedWords(260),
    whenToUse: "- One\n- Two\n- Three\n- Four\n- Five",
    whenNotToUse: "- One\n- Two\n- Three\n- Four\n- Five",
  }).valid,
  true
);

assert.deepEqual(validateCategoryOverviewContent({ overview: repeatedWords(80) }).valid, false);
assert.deepEqual(validateCategoryOverviewContent({ overview: repeatedWords(160) }).valid, true);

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
  "verdict has 120 words, expected at least 550",
]);

assert.equal(corrected.system, "system");
assert.equal(corrected.maxTokens, 100);
assert.match(corrected.user, /CONTENT SHAPE CORRECTION REQUIRED/);
assert.match(corrected.user, /Regenerate the ENTIRE JSON response/);

const generatorSource = readFileSync("scripts/lib/legacy-ai-content.ts", "utf8");
const groundingVerificationSource = readFileSync("scripts/lib/grounding-verification.ts", "utf8");

assert.doesNotMatch(generatorSource, /generateWithGroundingValidation/);
assert.match(generatorSource, /validateComparisonContent/);
assert.match(generatorSource, /validatePackageSummaryContent/);
assert.match(generatorSource, /validateCategoryOverviewContent/);
assert.match(groundingVerificationSource, /buildShapeCorrectionPrompt/);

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
