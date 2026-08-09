import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, existsSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  EVAL_ALLOWED_MODELS,
  EVAL_MAX_COST,
  EVAL_SCREEN_CANDIDATES,
  assertNoCredentials,
  buildEvalRolePolicies,
  getEvalModelPricing,
  isRecoverableEvalAttemptFailure,
  loadEvalCorpus,
  parseEvalOptions,
  planEvalRun,
  runIsolatedEvalAttempt,
  writeEvalArtifacts,
} from "../lib/facts-first-eval";
import { RoleCallError } from "../lib/ai-model-policy";

assert.deepEqual(EVAL_SCREEN_CANDIDATES, [
  "google/gemini-2.5-flash-lite",
  "openai/gpt-5.6-luna",
  "google/gemini-3.1-flash-lite",
]);
assert.deepEqual(
  EVAL_ALLOWED_MODELS,
  new Set([...EVAL_SCREEN_CANDIDATES, "openai/gpt-oss-120b", "qwen/qwen3-235b-a22b-2507"])
);
assert.equal(EVAL_MAX_COST, 0.5);
for (const excluded of [
  "deepseek/deepseek-v4-flash",
  "x-ai/grok-4.3",
  "anthropic/claude-haiku-4.5",
  "openrouter/auto",
  "google/gemini-3.1-flash-lite:latest",
]) {
  assert.equal(EVAL_ALLOWED_MODELS.has(excluded), false, `${excluded} must not be allowed`);
}

assert.deepEqual(getEvalModelPricing("google/gemini-2.5-flash-lite"), {
  input: 0.1,
  output: 0.4,
});
assert.deepEqual(getEvalModelPricing("openai/gpt-5.6-luna"), {
  input: 0.1,
  output: 0.6,
});
assert.deepEqual(getEvalModelPricing("openai/gpt-oss-120b"), {
  input: 0.05,
  output: 0.25,
});
assert.equal(buildEvalRolePolicies("openai/gpt-oss-120b")[0]!.reasoningEffort, "low");
assert.deepEqual(getEvalModelPricing("qwen/qwen3-235b-a22b-2507"), {
  input: 0.1,
  output: 0.6,
});
assert.equal(buildEvalRolePolicies("qwen/qwen3-235b-a22b-2507")[0]!.reasoningEffort, null);
assert.throws(
  () => getEvalModelPricing("deepseek/deepseek-v4-flash"),
  /Missing evaluation pricing/
);

const defaultOptions = parseEvalOptions(["--stage=screen", "--max-cost=0.05"]);
assert.equal(defaultOptions.yes, false);
assert.deepEqual(defaultOptions.models, [...EVAL_SCREEN_CANDIDATES]);
assert.equal(defaultOptions.trials, 1);

assert.deepEqual(
  parseEvalOptions([
    "--stage=screen",
    "--models=google/gemini-2.5-flash-lite,openai/gpt-5.6-luna,google/gemini-3.1-flash-lite",
    "--max-cost=0.05",
    "--yes",
  ]).yes,
  true
);
assert.deepEqual(
  parseEvalOptions([
    "--stage=finalist",
    "--models=google/gemini-2.5-flash-lite,openai/gpt-5.6-luna",
    "--max-cost=0.10",
    "--yes",
  ]).stage,
  "finalist"
);
assert.deepEqual(
  parseEvalOptions([
    "--stage=stability",
    "--models=openai/gpt-5.6-luna",
    "--trials=2",
    "--max-cost=0.10",
    "--yes",
  ]).trials,
  2
);
assert.deepEqual(
  parseEvalOptions([
    "--stage=stability",
    "--models=openai/gpt-5.6-luna",
    "--trials=3",
    "--max-cost=0.10",
    "--yes",
  ]).trials,
  3
);

assert.throws(() => parseEvalOptions(["--yes"]), /max-cost/);
assert.throws(() => parseEvalOptions(["--max-cost=0"]), /greater than zero/);
assert.throws(() => parseEvalOptions(["--max-cost=not-a-number"]), /finite/);
assert.throws(() => parseEvalOptions(["--max-cost=0.51"]), /0\.50/);
assert.throws(
  () => parseEvalOptions(["--models=deepseek/deepseek-v4-flash", "--max-cost=0.05"]),
  /not in the approved evaluation shortlist/
);
assert.throws(
  () => parseEvalOptions(["--stage=finalist", "--max-cost=0.10", "--yes"]),
  /exactly two models/
);
assert.throws(
  () =>
    parseEvalOptions([
      "--stage=finalist",
      "--models=openai/gpt-5.6-luna",
      "--max-cost=0.10",
      "--yes",
    ]),
  /exactly two models/
);
assert.throws(
  () =>
    parseEvalOptions([
      "--stage=stability",
      "--models=openai/gpt-5.6-luna",
      "--max-cost=0.10",
      "--yes",
    ]),
  /--trials/
);
assert.throws(
  () =>
    parseEvalOptions([
      "--stage=stability",
      "--models=openai/gpt-5.6-luna",
      "--trials=4",
      "--max-cost=0.10",
      "--yes",
    ]),
  /2 or 3/
);
assert.throws(
  () =>
    parseEvalOptions([
      "--stage=screen",
      "--models=openai/gpt-5.6-luna",
      "--trials=2",
      "--max-cost=0.10",
      "--yes",
    ]),
  /only allowed for the stability stage/
);
assert.throws(() => parseEvalOptions(["--bogus"]), /Unknown argument/);

const fixtures = loadEvalCorpus();
const screenPlan = planEvalRun(parseEvalOptions(["--stage=screen", "--max-cost=0.05"]), fixtures);
assert.equal(screenPlan.stage, "screen");
assert.equal(screenPlan.extractionFixtures.length, 1);
assert.deepEqual(screenPlan.writingFixtures, ["got-vs-superagent"]);
assert.equal(screenPlan.worstCaseCost > 0, true);
assert.ok(screenPlan.worstCaseCost < 0.5);

const finalistPlan = planEvalRun(
  parseEvalOptions([
    "--stage=finalist",
    "--models=google/gemini-2.5-flash-lite,openai/gpt-5.6-luna",
    "--max-cost=0.10",
    "--yes",
  ]),
  fixtures
);
assert.deepEqual(finalistPlan.models, ["google/gemini-2.5-flash-lite", "openai/gpt-5.6-luna"]);
assert.ok(finalistPlan.extractionFixtures.length + finalistPlan.writingFixtures.length >= 5);

const stabilityPlan = planEvalRun(
  parseEvalOptions([
    "--stage=stability",
    "--models=openai/gpt-5.6-luna",
    "--trials=2",
    "--max-cost=0.10",
    "--yes",
  ]),
  fixtures
);
assert.equal(stabilityPlan.trials, 2);
assert.ok(stabilityPlan.extractionFixtures.length + stabilityPlan.writingFixtures.length >= 2);
for (const id of [...stabilityPlan.extractionFixtures, ...stabilityPlan.writingFixtures]) {
  const fixture = fixtures.find((candidate) => candidate.id === id);
  assert.equal(fixture?.bank, "regression", `stability scope must be regression fixtures: ${id}`);
}

for (const id of [
  ...new Set([
    ...screenPlan.writingFixtures,
    ...finalistPlan.writingFixtures,
    ...stabilityPlan.writingFixtures,
  ]),
]) {
  const fixture = fixtures.find((candidate) => candidate.id === id);
  assert.ok(fixture && fixture.kind !== "extraction", `live writing fixture ${id} must exist`);
  assert.equal((fixture as typeof fixture & { live?: boolean }).live, true);
  const factCounts = new Map<string, number>();
  for (const fact of fixture.facts) {
    factCounts.set(fact.packageName, (factCounts.get(fact.packageName) ?? 0) + 1);
  }
  for (const [packageName, count] of factCounts) {
    assert.ok(count >= 6, `${id} needs at least 6 facts for ${packageName}; found ${count}`);
  }
}

assert.throws(
  () =>
    planEvalRun(
      parseEvalOptions([
        "--stage=stability",
        "--models=openai/gpt-5.6-luna",
        "--trials=3",
        "--max-cost=0.50",
        "--yes",
      ]),
      fixtures
    ),
  /worst-case cost .* exceeds the global cap/,
  "trials=3 on Luna projects above the global $0.50 cap and must be rejected at plan time"
);

for (const args of [
  [
    "--stage=screen",
    "--models=google/gemini-2.5-flash-lite,openai/gpt-5.6-luna,google/gemini-3.1-flash-lite",
    "--max-cost=0.50",
    "--yes",
  ],
  [
    "--stage=finalist",
    "--models=google/gemini-2.5-flash-lite,openai/gpt-5.6-luna",
    "--max-cost=0.50",
    "--yes",
  ],
  ["--stage=stability", "--models=openai/gpt-5.6-luna", "--trials=2", "--max-cost=0.50", "--yes"],
]) {
  const plan = planEvalRun(parseEvalOptions(args), fixtures);
  assert.ok(
    plan.worstCaseCost <= 0.5,
    `documented paid command must fit the $0.50 cap: ${args.join(" ")} worst-case $${plan.worstCaseCost.toFixed(4)}`
  );
}

assert.deepEqual(
  buildEvalRolePolicies("openai/gpt-5.6-luna").map((policy) => policy.role),
  ["fact_extractor", "fact_verifier", "content_writer", "content_auditor"]
);
assert.equal(buildEvalRolePolicies("openai/gpt-5.6-luna")[0]!.reasoningEffort, "medium");
assert.equal(buildEvalRolePolicies("google/gemini-2.5-flash-lite")[0]!.reasoningEffort, null);

assert.equal(
  isRecoverableEvalAttemptFailure(
    new RoleCallError("schema_invalid", 0.001, null, null, "example/model")
  ),
  true
);
for (const code of [
  "transport_error",
  "budget_exceeded",
  "catalog_ineligible",
  "input_limit_exceeded",
] as const) {
  assert.equal(
    isRecoverableEvalAttemptFailure(new RoleCallError(code, 0, null, null, "example/model")),
    false,
    `${code} must stop the evaluation run`
  );
}
await assert.doesNotReject(() =>
  runIsolatedEvalAttempt(async () => {
    throw new RoleCallError("schema_invalid", 0.001, null, null, "example/model");
  })
);
await assert.rejects(
  () =>
    runIsolatedEvalAttempt(async () => {
      throw new RoleCallError("transport_error", 0, null, null, "example/model");
    }),
  /transport_error/
);

assert.doesNotThrow(() => assertNoCredentials("plain prose without secrets"));
assert.throws(() => assertNoCredentials("apiKey=sk-or-v1-123456789012345678901234"), /credential/);
assert.throws(() => assertNoCredentials("token: github_pat_ABCDEFGHIJKLMNOP"), /credential/);

{
  const baseDirectory = mkdtempSync(join(tmpdir(), "facts-first-eval-artifacts-"));
  try {
    const directory = writeEvalArtifacts({
      runId: "test-run",
      baseDirectory,
      files: [
        { name: "manifest.json", content: JSON.stringify({ runId: "test-run" }) },
        { name: "summary.md", content: "# Summary\n\nNo model names or prices." },
      ],
    });
    assert.equal(existsSync(join(directory, "manifest.json")), true);
    assert.throws(
      () =>
        writeEvalArtifacts({
          runId: "test-run",
          baseDirectory,
          files: [{ name: "manifest.json", content: "{}" }],
        }),
      /already exists/
    );
    assert.throws(
      () =>
        writeEvalArtifacts({
          runId: "other-run",
          baseDirectory,
          files: [{ name: "leak.json", content: "password=super-secret" }],
        }),
      /credential/
    );
  } finally {
    rmSync(baseDirectory, { recursive: true, force: true });
  }
}

{
  const loaderUrl = new URL("../../node_modules/tsx/dist/loader.mjs", import.meta.url);
  const artifactDirectory = "artifacts/facts-first-eval";
  const artifactsBefore = existsSync(artifactDirectory)
    ? readdirSync(artifactDirectory).sort()
    : [];
  const spawned = spawnSync(
    process.execPath,
    [
      "--import",
      fileURLToPath(loaderUrl),
      "scripts/tests/facts-first-eval-live.test.ts",
      "--stage=screen",
      "--max-cost=0.05",
    ],
    { cwd: process.cwd(), encoding: "utf8", env: process.env }
  );
  assert.equal(spawned.status, 0, `${spawned.stdout}\n${spawned.stderr}`);
  assert.match(spawned.stdout, /Dry guard/);
  assert.match(spawned.stdout, /stage: screen/);
  assert.match(spawned.stdout, /google\/gemini-2\.5-flash-lite/);
  const artifactsAfter = existsSync(artifactDirectory) ? readdirSync(artifactDirectory).sort() : [];
  assert.deepEqual(artifactsAfter, artifactsBefore, "dry guard must not write artifacts");
}

{
  const loaderUrl = new URL("../../node_modules/tsx/dist/loader.mjs", import.meta.url);
  const runnerUrl = new URL("./facts-first-eval-live.test.ts", import.meta.url);
  const cwd = mkdtempSync(join(tmpdir(), "devpick-facts-eval-env-"));
  const env = { ...process.env };
  delete env.OPENROUTER_API_KEY;
  delete env.DOTENV_CONFIG_PATH;
  writeFileSync(join(cwd, ".env"), "OPENROUTER_API_KEY=test-only-key\n", "utf8");
  try {
    const spawned = spawnSync(
      process.execPath,
      [
        "--import",
        fileURLToPath(loaderUrl),
        "--input-type=module",
        "--eval",
        `await import(${JSON.stringify(runnerUrl.href)}); if (process.env.OPENROUTER_API_KEY !== "test-only-key") process.exit(1);`,
      ],
      { cwd, encoding: "utf8", env }
    );
    assert.equal(spawned.status, 0, `${spawned.stdout}\n${spawned.stderr}`);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

process.stdout.write("Facts-first eval safety tests passed\n");

assert.deepEqual(parseEvalOptions(["--", "--stage=screen", "--max-cost=0.05"]).stage, "screen");
