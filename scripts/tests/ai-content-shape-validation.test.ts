import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildShapeCorrectionPrompt,
  validateCategoryOverviewContent,
  validateComparisonContent,
  validatePackageSummaryContent,
} from "../lib/ai-content-shape";
import type { PackageData } from "../lib/prompts";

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

const corrected = buildShapeCorrectionPrompt({ system: "system", user: "user", maxTokens: 100 }, [
  "verdict has 120 words, expected at least 550",
]);

assert.equal(corrected.system, "system");
assert.equal(corrected.maxTokens, 100);
assert.match(corrected.user, /CONTENT SHAPE CORRECTION REQUIRED/);
assert.match(corrected.user, /Regenerate the ENTIRE JSON response/);

const generatorSource = readFileSync("scripts/generate-ai-content.ts", "utf8");

assert.match(generatorSource, /generateWithContentValidation/);
assert.match(generatorSource, /validateComparisonContent/);
assert.match(generatorSource, /validatePackageSummaryContent/);
assert.match(generatorSource, /validateCategoryOverviewContent/);
assert.match(generatorSource, /buildShapeCorrectionPrompt/);
