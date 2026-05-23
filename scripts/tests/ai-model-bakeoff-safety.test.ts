import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("scripts/tests/ai-model-bakeoff.test.ts", "utf8");
const openaiSource = readFileSync("scripts/lib/openai.ts", "utf8");
const packageJson = readFileSync("package.json", "utf8");

assert.match(source, /const DEFAULT_MAX_COST = 0\.05/);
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
assert.match(source, /openai\/gpt-5-nano/);
assert.match(source, /google\/gemini-3\.1-flash-lite/);
assert.match(source, /openai\/gpt-5-mini/);
assert.doesNotMatch(source, /\.insert\(/);
assert.doesNotMatch(source, /\.update\(/);
assert.doesNotMatch(source, /\.delete\(/);
assert.match(packageJson, /"test": "tsx scripts\/run-tests\.ts"/);
assert.doesNotMatch(packageJson, /"test:ai-bakeoff"/);
assert.match(
  openaiSource,
  /"openai\/gpt-5-nano": \{ input: 0\.05 \/ 1_000_000, output: 0\.4 \/ 1_000_000 \}/
);
assert.match(
  openaiSource,
  /"openai\/gpt-5-mini": \{ input: 0\.25 \/ 1_000_000, output: 2 \/ 1_000_000 \}/
);
assert.match(
  openaiSource,
  /"google\/gemini-3\.1-flash-lite": \{ input: 0\.25 \/ 1_000_000, output: 1\.5 \/ 1_000_000 \}/
);
