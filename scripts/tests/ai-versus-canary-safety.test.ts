import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  CANARY_GENERATOR_CONFIGS,
  CANARY_MODELS,
  CANARY_PHASE,
  CANARY_SAMPLES,
  CANARY_VERIFIER_CONFIG,
  MAX_CANARY_COST,
  aiVersusCanaryReportSchema,
  assertCanaryBudget,
  buildCanaryRequestConfig,
  buildCanaryReport,
  describeCanaryRequest,
  parseCanaryOptions,
  renderCanaryMarkdown,
  validateRslintIdentity,
} from "../lib/ai-versus-canary";
import { getModelPricing } from "../lib/openai";

assert.deepEqual(CANARY_MODELS, [
  "google/gemini-3.1-flash-lite",
  "x-ai/grok-4.3",
  "openai/gpt-5.6-luna",
]);
assert.equal(CANARY_PHASE, "phase_2");
assert.deepEqual(CANARY_GENERATOR_CONFIGS, {
  "google/gemini-3.1-flash-lite": { reasoningEffort: "medium" },
  "x-ai/grok-4.3": { reasoningEffort: "medium" },
  "openai/gpt-5.6-luna": { reasoningEffort: "medium" },
});
assert.deepEqual(CANARY_VERIFIER_CONFIG, {
  model: "anthropic/claude-haiku-4.5",
  reasoningEffort: null,
});
assert.deepEqual(CANARY_SAMPLES, [
  {
    slug: "biomejs-biome-vs-rslint-core",
    packageA: "@biomejs/biome",
    packageB: "@rslint/core",
  },
]);
assert.deepEqual(buildCanaryRequestConfig("google/gemini-3.1-flash-lite", "generator"), {
  model: "google/gemini-3.1-flash-lite",
  reasoning_effort: "medium",
});
assert.deepEqual(buildCanaryRequestConfig("x-ai/grok-4.3", "generator"), {
  model: "x-ai/grok-4.3",
  reasoning_effort: "medium",
});
assert.deepEqual(buildCanaryRequestConfig("x-ai/grok-4.3", "verifier"), {
  model: "anthropic/claude-haiku-4.5",
});
assert.equal(
  describeCanaryRequest("google/gemini-3.1-flash-lite", "verifier"),
  "verifier response from anthropic/claude-haiku-4.5"
);
assert.equal(
  describeCanaryRequest("x-ai/grok-4.3", "generator"),
  "generator response from x-ai/grok-4.3"
);
assert.deepEqual(getModelPricing("x-ai/grok-4.3"), {
  input: 1.25 / 1_000_000,
  output: 2.5 / 1_000_000,
});
assert.deepEqual(getModelPricing("openai/gpt-5.4-mini"), {
  input: 0.75 / 1_000_000,
  output: 4.5 / 1_000_000,
});
assert.deepEqual(getModelPricing("openai/gpt-5.6-luna"), {
  input: 0.1 / 1_000_000,
  output: 0.6 / 1_000_000,
});
assert.deepEqual(getModelPricing("anthropic/claude-haiku-4.5"), {
  input: 1 / 1_000_000,
  output: 5 / 1_000_000,
});
assert.deepEqual(
  validateRslintIdentity(
    "@rslint/core is written in Go and powered by typescript-go. Ultracite uses Rust-based tooling."
  ),
  { valid: true, violations: [] }
);
assert.deepEqual(validateRslintIdentity("@rslint/core is a Rust-based linter."), {
  valid: false,
  violations: ["Rslint identity must reject stale Rust framing and mention Go or typescript-go"],
});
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
  phase: "phase_2",
  maxCost: 0.5,
  spent: 0.02,
  verifierModel: "anthropic/claude-haiku-4.5",
  verifierReasoningEffort: null,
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
      reasoningEffort: CANARY_GENERATOR_CONFIGS[model].reasoningEffort ?? null,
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

assert.equal(aiVersusCanaryReportSchema.parse(report).results.length, 3);
assert.equal(report.costBasis, "conservative_pricing_table_estimate");
const markdown = renderCanaryMarkdown(report);
for (const sample of CANARY_SAMPLES) assert.match(markdown, new RegExp(sample.slug));
for (const model of CANARY_MODELS) assert.ok(markdown.includes(model));
assert.ok(markdown.includes("$0.0200"));
assert.ok(markdown.includes("Conservative estimated cost"));
assert.ok(markdown.includes("anthropic/claude-haiku-4.5"));
assert.ok(markdown.includes("phase_2"));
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
assert.match(dryRun.stdout, /Phase 2/);
assert.match(dryRun.stdout, /1 comparison, 3 models/);
assert.match(dryRun.stdout, /anthropic\/claude-haiku-4\.5/);
assert.match(dryRun.stdout, /\$0\.5000/);
const artifactsAfter = existsSync(artifactDirectory) ? readdirSync(artifactDirectory).sort() : [];
assert.deepEqual(artifactsAfter, artifactsBefore);

process.stdout.write("AI versus canary safety tests passed\n");
