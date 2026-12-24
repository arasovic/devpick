import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  costForTokens,
  estimateInputTokens,
  exceedsCostCap,
  generateWithCorrection,
  ModelCallError,
  parseModelBakeoffOptions,
  withReasoningAllowance,
  type BakeoffPrompt,
} from "../lib/ai/model-bakeoff";

const harness = "scripts/tests/ai-model-bakeoff.test.ts";

assert.deepEqual(parseModelBakeoffOptions([]), {
  approved: false,
  maxCost: 0.25,
  models: ["openai/gpt-6-luna"],
  tasks: undefined,
  mode: "legacy",
  variant: "readme",
  effort: "none",
  outFile: undefined,
});
assert.deepEqual(
  parseModelBakeoffOptions([
    "--",
    "--yes",
    "--max-cost=2",
    "--models=openai/gpt-6-luna, deepseek/deepseek-v4.1-flash,",
    "--tasks=winston, logging",
    "--mode=classification",
    "--variant=knowledge",
    "--effort=medium",
    "--out=samples.json",
  ]),
  {
    approved: true,
    maxCost: 2,
    models: ["openai/gpt-6-luna", "deepseek/deepseek-v4.1-flash"],
    tasks: ["winston", "logging"],
    mode: "classification",
    variant: "knowledge",
    effort: "medium",
    outFile: "samples.json",
  }
);
for (const value of ["2.01", "0", "-1", "", "abc", "Infinity"]) {
  assert.throws(() => parseModelBakeoffOptions([`--max-cost=${value}`]), {
    message: "--max-cost must be >0 and <=2.00",
  });
}
for (const mode of ["grounded", ""]) {
  assert.throws(() => parseModelBakeoffOptions(["--yes", `--mode=${mode}`]), {
    message: `--mode must be legacy or classification, got ${mode}`,
  });
}
for (const variant of ["metadata", "both", ""]) {
  assert.throws(() => parseModelBakeoffOptions(["--yes", `--variant=${variant}`]), {
    message: `--variant must be readme or knowledge, got ${variant}`,
  });
}
assert.throws(() => parseModelBakeoffOptions(["--yes", "--effort=max"]), {
  message: "--effort must be none, low, medium, high, got max",
});
assert.throws(() => parseModelBakeoffOptions(["--yes", "--out="]), {
  message: "--out needs a file path",
});
for (const arg of ["--varaint=readme", "--variant", "--max-cost", "--yes=1", "--dry-run", "yes"]) {
  assert.throws(() => parseModelBakeoffOptions(["--yes", arg]), {
    message: `Unknown argument: ${arg}`,
  });
}

assert.equal(costForTokens("openai/gpt-6-luna", 1_000_000, 0), 0.1);
assert.equal(costForTokens("openai/gpt-6-luna", 0, 1_000_000), 0.5);

assert.equal(estimateInputTokens("abcde", "fgh"), 2);
assert.equal(estimateInputTokens("abcde", "fghi"), 3);

const outputOnly = { system: "", user: "", maxTokens: 250_000 };
assert.equal(withReasoningAllowance(outputOnly, "none"), outputOnly);
assert.equal(withReasoningAllowance({ maxTokens: 600 }, "medium").maxTokens, 16_600);
assert.equal(exceedsCostCap("openai/gpt-6-luna", outputOnly, 0.125, 0.25), false);
assert.equal(exceedsCostCap("openai/gpt-6-luna", outputOnly, 0.126, 0.25), true);
assert.equal(
  exceedsCostCap("openai/gpt-6-luna", { ...outputOnly, user: "abcd" }, 0.125, 0.25),
  true
);
assert.throws(
  () => exceedsCostCap("openai/unpriced", outputOnly, 0, 0.25),
  /Missing pricing for model: openai\/unpriced/
);

const prompt: BakeoffPrompt = { system: "SYSTEM", user: "ORIGINAL", maxTokens: 10 };
const usage = { cost: 0.01, promptTokens: 100, completionTokens: 20 };
const requireValid = (data: object) => {
  const violations = "valid" in data ? [] : ["summary is missing"];
  return { valid: violations.length === 0, violations };
};

function fakeCalls(...responses: Array<object | Error>) {
  const prompts: BakeoffPrompt[] = [];
  const call = async (sent: BakeoffPrompt) => {
    prompts.push(sent);
    const response = responses[prompts.length - 1];
    if (response instanceof Error) throw response;
    return { ...usage, data: response, finishReason: "stop" };
  };
  return { prompts, call };
}

const affordable = () => true;

async function testCorrectionFlow() {
  const passing = fakeCalls({ valid: 1 });
  assert.deepEqual(await generateWithCorrection(prompt, requireValid, passing.call, affordable), {
    ...usage,
    data: { valid: 1 },
    violations: [],
    corrected: false,
    firstViolations: [],
  });
  assert.deepEqual(passing.prompts, [prompt]);

  const repaired = fakeCalls({ text: "bad" }, { valid: 2 });
  assert.deepEqual(await generateWithCorrection(prompt, requireValid, repaired.call, affordable), {
    cost: 0.02,
    promptTokens: 200,
    completionTokens: 40,
    data: { valid: 2 },
    violations: [],
    corrected: true,
    firstViolations: ["summary is missing"],
  });
  assert.equal(repaired.prompts.length, 2);
  assert.equal(repaired.prompts[1].system, "SYSTEM");
  assert.match(repaired.prompts[1].user, /^ORIGINAL\n[\s\S]*- summary is missing/);

  const stillBad = fakeCalls({ text: "bad" }, { text: "worse" });
  const failed = await generateWithCorrection(prompt, requireValid, stillBad.call, affordable);
  assert.equal(stillBad.prompts.length, 2);
  assert.deepEqual(failed.data, { text: "worse" });
  assert.deepEqual(failed.violations, ["summary is missing"]);

  const capped = fakeCalls({ text: "bad" });
  const capChecks: Array<{ longer: boolean; spent: number }> = [];
  const skipped = await generateWithCorrection(prompt, requireValid, capped.call, (next, spent) => {
    capChecks.push({ longer: next.user.length > prompt.user.length, spent });
    return false;
  });
  assert.equal(capped.prompts.length, 1);
  assert.deepEqual(capChecks, [{ longer: true, spent: 0.01 }]);
  assert.deepEqual(skipped, {
    ...usage,
    data: { text: "bad" },
    violations: ["summary is missing"],
    corrected: false,
    firstViolations: ["summary is missing"],
  });

  const broken = fakeCalls({ text: "bad" }, new ModelCallError("Empty model response", usage));
  const charged = await generateWithCorrection(prompt, requireValid, broken.call, affordable);
  assert.equal(charged.cost, 0.02);
  assert.equal(charged.promptTokens, 200);
  assert.equal(charged.corrected, true);
  assert.deepEqual(charged.data, { text: "bad" });
  assert.deepEqual(charged.violations, [
    "summary is missing",
    "Correction call failed: Empty model response",
  ]);

  const firstCallFails = fakeCalls(new ModelCallError("Empty model response", usage));
  await assert.rejects(
    generateWithCorrection(prompt, requireValid, firstCallFails.call, affordable),
    { name: "ModelCallError", usage }
  );
}

testCorrectionFlow().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

function runWithoutCredentials(...args: string[]) {
  return spawnSync(process.execPath, ["--import", "tsx", harness, ...args], {
    encoding: "utf8",
    env: { ...process.env, OPENROUTER_API_KEY: "", DATABASE_URL: "" },
  });
}

const unapproved = runWithoutCredentials("--mode=classification");
assert.equal(unapproved.status, 0, unapproved.stderr);
assert.match(unapproved.stdout, /Dry guard: this script can spend up to \$0\.2500\./);

const unknownMode = runWithoutCredentials("--yes", "--mode=grounded");
assert.equal(unknownMode.status, 1);
assert.equal(unknownMode.stderr, "--mode must be legacy or classification, got grounded\n");

const unknownVariant = runWithoutCredentials("--yes", "--variant=both");
assert.equal(unknownVariant.status, 1);
assert.equal(unknownVariant.stderr, "--variant must be readme or knowledge, got both\n");

const unknownArgument = runWithoutCredentials("--yes", "--varaint=readme");
assert.equal(unknownArgument.status, 1);
assert.equal(unknownArgument.stderr, "Unknown argument: --varaint=readme\n");

const source = readFileSync(harness, "utf8");
assert.match(
  source,
  /if \(exceedsCostCap\(model, task, spent, options\.maxCost\)\) \{[\s\S]*?continue;[\s\S]*?await runTask\(client, model, task, spent\)/
);
assert.match(source, /spent \+= result\.cost/);
assert.match(source, /exceedsCostCap\(model, prompt, spent \+ firstCost, options\.maxCost\)/);
assert.match(source, /timeout: 120_000/);
assert.match(source, /maxRetries: 0/);
assert.match(
  source,
  /\{ \.\.\.error\.usage, pass: false, firstPass: false, details: error\.message \}/
);
assert.match(source, /reasoning: \{ effort: options\.effort \}/);
assert.match(source, /reasoning_tokens/);
assert.match(source, /violations=\$\{JSON\.stringify\(violations\)\}/);
assert.match(source, /comparison: comparisonContentSchema/);
assert.match(source, /options\.mode === "classification"/);
assert.match(source, /categoryClassificationSchema\.safeParse/);
assert.match(source, /const pass = finishReason === "stop" && correct;/);
assert.match(source, /Mislabeled classification sample/);
assert.match(source, /printClassificationBreakdown\(results\);/);
assert.match(source, /row\.details\.includes\("finish=length"\)/);
assert.match(source, /Invalid JSON response finish=\$\{finishReason\}/);
assert.match(source, /@rslint\/core/);
assert.match(source, /ultracite/);
assert.match(source, /@vercel\/remote-rush/);
assert.match(source, /written in Rust\|Rust-based/i);
assert.match(source, /Go\|typescript-go/i);
assert.match(source, /process\.exitCode = 1/);
assert.doesNotMatch(source, /\.insert\(/);
assert.doesNotMatch(source, /\.update\(/);
assert.doesNotMatch(source, /\.delete\(/);
assert.doesNotMatch(source, /ensureComparisonPairs/);
