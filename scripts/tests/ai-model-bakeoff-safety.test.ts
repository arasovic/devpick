import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  costForTokens,
  estimateInputTokens,
  exceedsCostCap,
  parseModelBakeoffOptions,
} from "../lib/ai/model-bakeoff";

const harness = "scripts/tests/ai-model-bakeoff.test.ts";

assert.deepEqual(parseModelBakeoffOptions([]), {
  approved: false,
  maxCost: 0.25,
  models: ["openai/gpt-6-luna"],
  tasks: undefined,
  mode: "legacy",
  variant: "metadata",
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
    "--variant=readme",
    "--out=samples.json",
  ]),
  {
    approved: true,
    maxCost: 2,
    models: ["openai/gpt-6-luna", "deepseek/deepseek-v4.1-flash"],
    tasks: ["winston", "logging"],
    mode: "classification",
    variant: "readme",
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
for (const variant of ["both", ""]) {
  assert.throws(() => parseModelBakeoffOptions(["--yes", `--variant=${variant}`]), {
    message: `--variant must be metadata or readme, got ${variant}`,
  });
}
assert.throws(() => parseModelBakeoffOptions(["--yes", "--out="]), {
  message: "--out needs a file path",
});
for (const arg of ["--varaint=readme", "--variant", "--max-cost", "--yes=1", "--dry-run", "yes"]) {
  assert.throws(() => parseModelBakeoffOptions(["--yes", arg]), {
    message: `Unknown argument: ${arg}`,
  });
}

for (const [model, input, output] of [
  ["google/gemini-2.5-flash-lite", 0.1, 0.4],
  ["openai/gpt-5.6-luna", 0.2, 1.2],
  ["openai/gpt-6-luna", 0.2, 1.0],
  ["anthropic/claude-haiku-5.5", 0.11, 0.55],
  ["deepseek/deepseek-v4.1-flash", 0.6, 2.4],
] as const) {
  assert.equal(costForTokens(model, 1_000_000, 0), input);
  assert.equal(costForTokens(model, 0, 1_000_000), output);
}

assert.equal(estimateInputTokens("abcde", "fgh"), 2);
assert.equal(estimateInputTokens("abcde", "fghi"), 3);

const outputOnly = { system: "", user: "", maxTokens: 125_000 };
assert.equal(exceedsCostCap("openai/gpt-6-luna", outputOnly, 0.125, 0.25), false);
assert.equal(exceedsCostCap("openai/gpt-6-luna", outputOnly, 0.126, 0.25), true);
assert.equal(
  exceedsCostCap("openai/gpt-6-luna", { ...outputOnly, user: "abcd" }, 0.125, 0.25),
  true
);
assert.throws(
  () => exceedsCostCap("openai/unpriced", outputOnly, 0, 0.25),
  /Missing bake-off pricing for openai\/unpriced/
);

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
assert.equal(unknownVariant.stderr, "--variant must be metadata or readme, got both\n");

const unknownArgument = runWithoutCredentials("--yes", "--varaint=readme");
assert.equal(unknownArgument.status, 1);
assert.equal(unknownArgument.stderr, "Unknown argument: --varaint=readme\n");

const source = readFileSync(harness, "utf8");
assert.match(
  source,
  /if \(exceedsCostCap\(model, task, spent, options\.maxCost\)\) \{[\s\S]*?continue;[\s\S]*?await runTask\(client, model, task\)/
);
assert.match(source, /spent \+= result\.cost/);
assert.match(source, /spent \+= error\.cost/);
assert.match(source, /timeout: 45_000/);
assert.match(source, /maxRetries: 0/);
assert.match(
  source,
  /results\.push\(\{\s+model,\s+label: task\.label,\s+kind: task\.kind,\s+pass: false,/
);
assert.match(source, /\.\.\.\(effort \? \{ reasoning: \{ effort \} \} : \{\}\)/);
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
