import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("scripts/tests/ai-model-bakeoff.test.ts", "utf8");
const openaiSource = readFileSync("scripts/lib/openai.ts", "utf8");
const packageJson = readFileSync("package.json", "utf8");

assert.match(source, /const DEFAULT_MAX_COST = 0\.25/);
assert.match(source, /const MAX_ALLOWED_COST = 2\.0/);
assert.match(source, /--max-cost=/);
assert.match(source, /--yes/);
assert.match(source, /estimateTaskMaxCost/);
assert.match(source, /if \(spent \+ maxCost > maxCostLimit\)/);
assert.match(source, /timeout: 45_000/);
assert.match(source, /maxRetries: 0/);
assert.match(source, /ModelCallError/);
assert.match(
  source,
  /results\.push\(\{\s+model,\s+label: task\.label,\s+kind: task\.kind,\s+pass: false,/
);
assert.match(source, /google\/gemini-2\.5-flash-lite/);
assert.match(source, /openai\/gpt-5\.6-luna/);
assert.match(source, /"openai\/gpt-5\.6-luna": \{ input: 0\.2, output: 1\.2 \}/);
assert.match(source, /"deepseek\/deepseek-v4\.1-flash": \{ input: 0\.6, output: 2\.4 \}/);
assert.match(source, /\.\.\.\(effort \? \{ reasoning: \{ effort \} \} : \{\}\)/);
assert.match(source, /reasoning_tokens/);
assert.match(source, /--mode=/);
assert.match(source, /violations=\$\{JSON\.stringify\(violations\)\}/);
assert.match(source, /legacyComparisonContentSchema/);
assert.match(source, /modeArg === "classification"/);
assert.match(source, /categoryClassificationSchema\.safeParse/);
assert.match(source, /const pass = finishReason === "stop" && correct;/);
assert.match(source, /Mislabeled classification sample/);
assert.match(source, /printClassificationBreakdown\(results\);/);
assert.match(source, /row\.details\.includes\("finish=length"\)/);
assert.match(source, /Invalid JSON response finish=\$\{finishReason\}/);
assert.match(
  source,
  /if \(promptMode === "legacy"\) return \{ validation: null, cost: accruedCost \}/
);
assert.match(source, /@rslint\/core/);
assert.match(source, /ultracite/);
assert.match(source, /@vercel\/remote-rush/);
assert.match(source, /written in Rust\|Rust-based/i);
assert.match(source, /Go\|typescript-go/i);
assert.match(source, /validateGroundingEvidence/);
assert.match(source, /buildGroundingVerificationPrompt/);
assert.match(source, /groundingVerificationSchema\.safeParse/);
assert.match(source, /process\.exitCode = 1/);
assert.match(source, /buildPackageFingerprint/);
assert.match(source, /aiContent\.groundingFingerprint !== expectedFingerprint/);
assert.match(source, /grounding/i);
assert.match(source, /maxCostLimit > MAX_ALLOWED_COST/);
assert.doesNotMatch(source, /\.insert\(/);
assert.doesNotMatch(source, /\.update\(/);
assert.doesNotMatch(source, /\.delete\(/);
assert.match(packageJson, /"test": "tsx scripts\/run-tests\.ts"/);
assert.doesNotMatch(packageJson, /"test:ai-bakeoff"/);
assert.match(
  openaiSource,
  /"openai\/gpt-5\.6-luna": \{ input: 0\.2 \/ 1_000_000, output: 1\.2 \/ 1_000_000 \}/
);
assert.match(openaiSource, /maxRetries: 0/);
