import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  CANARY_MODELS,
  CANARY_SAMPLES,
  MAX_CANARY_COST,
  aiVersusCanaryReportSchema,
  assertCanaryBudget,
  buildCanaryReport,
  parseCanaryOptions,
  renderCanaryMarkdown,
} from "../lib/ai-versus-canary";

assert.deepEqual(CANARY_MODELS, ["google/gemini-2.5-flash-lite", "openai/gpt-5.6-luna"]);
assert.deepEqual(CANARY_SAMPLES, [
  {
    slug: "biomejs-biome-vs-rslint-core",
    packageA: "@biomejs/biome",
    packageB: "@rslint/core",
  },
  {
    slug: "rslint-core-vs-ultracite",
    packageA: "@rslint/core",
    packageB: "ultracite",
  },
]);
assert.equal(MAX_CANARY_COST, 0.5);

assert.deepEqual(parseCanaryOptions(["--max-cost=0.50"]), {
  yes: false,
  maxCost: 0.5,
});
assert.deepEqual(parseCanaryOptions(["--yes", "--max-cost=0.50"]), {
  yes: true,
  maxCost: 0.5,
});
assert.throws(() => parseCanaryOptions([]), /--max-cost/);
assert.throws(() => parseCanaryOptions(["--yes"]), /--max-cost/);
assert.throws(() => parseCanaryOptions(["--max-cost=0"]), /greater than zero/);
assert.throws(() => parseCanaryOptions(["--max-cost=not-a-number"]), /finite number/);
assert.throws(() => parseCanaryOptions(["--max-cost=0.51"]), /0\.50/);

assert.doesNotThrow(() => assertCanaryBudget({ spent: 0.39, projected: 0.11, limit: 0.5 }));
assert.throws(() => assertCanaryBudget({ spent: 0.4, projected: 0.11, limit: 0.5 }), /exceed/);

const report = buildCanaryReport({
  runId: "2026-08-08T12-00-00-000Z",
  startedAt: "2026-08-08T12:00:00.000Z",
  finishedAt: "2026-08-08T12:01:00.000Z",
  maxCost: 0.5,
  spent: 0.02,
  decision: "proceed_to_broader_bakeoff",
  sources: [
    {
      packageName: "@rslint/core",
      packageVersion: "0.2.0",
      kind: "npm_readme",
      url: "https://registry.npmjs.org/%40rslint%2Fcore",
      hash: "a".repeat(64),
    },
  ],
  results: CANARY_SAMPLES.flatMap((sample) =>
    CANARY_MODELS.map((model) => ({
      model,
      slug: sample.slug,
      packageA: sample.packageA,
      packageB: sample.packageB,
      status: "pass" as const,
      pass: true,
      projectedCost: 0.01,
      cost: 0.005,
      timeMs: 1_000,
      usage: { promptTokens: 1_000, completionTokens: 500 },
      gates: { schema: true, shape: true, grounding: true, identity: true },
      violations: [],
      content: {
        verdict: `${sample.packageA} and ${sample.packageB} have different tradeoffs.`,
        criteria: {},
        groundingClaims: [],
      },
    }))
  ),
});

assert.equal(aiVersusCanaryReportSchema.parse(report).results.length, 4);
assert.equal(report.costBasis, "conservative_pricing_table_estimate");
const markdown = renderCanaryMarkdown(report);
for (const sample of CANARY_SAMPLES) assert.match(markdown, new RegExp(sample.slug));
for (const model of CANARY_MODELS) assert.ok(markdown.includes(model));
assert.ok(markdown.includes("$0.0200"));
assert.ok(markdown.includes("Conservative estimated cost"));
assert.ok(markdown.includes("Verdict words: 6; criteria: 0"));
assert.ok(!markdown.includes("sourceText"));
assert.ok(!markdown.includes("apiKey"));

const artifactDirectory = resolve("artifacts/ai-versus-canary");
const artifactsBefore = existsSync(artifactDirectory) ? readdirSync(artifactDirectory).sort() : [];
const dryRun = spawnSync("pnpm", ["canary:ai-versus", "--", "--max-cost=0.50"], {
  cwd: process.cwd(),
  encoding: "utf8",
  env: process.env,
});
assert.equal(dryRun.status, 0, `${dryRun.stdout}\n${dryRun.stderr}`);
assert.match(dryRun.stdout, /Dry guard/);
assert.match(dryRun.stdout, /2 comparisons, 2 models/);
assert.match(dryRun.stdout, /\$0\.5000/);
const artifactsAfter = existsSync(artifactDirectory) ? readdirSync(artifactDirectory).sort() : [];
assert.deepEqual(artifactsAfter, artifactsBefore);

process.stdout.write("AI versus canary safety tests passed\n");
