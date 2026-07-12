import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const englishGuide = readFileSync("docs/auto-growth.md", "utf8");
const weeklyWorkflow = readFileSync(".github/workflows/weekly-discovery.yml", "utf8");
const nightlyWorkflow = readFileSync(".github/workflows/nightly-update.yml", "utf8");
const discoverySource = readFileSync("scripts/discover-packages.ts", "utf8");
const evaluationSource = readFileSync("scripts/evaluate-candidates.ts", "utf8");
const approvalSource = readFileSync("scripts/approve-packages.ts", "utf8");
const openAiSource = readFileSync("scripts/lib/openai.ts", "utf8");
const modelConfig = JSON.parse(readFileSync("data/ai-overrides.json", "utf8"));

assert.match(weeklyWorkflow, /cron: "0 6 \* \* 1"/);
assert.match(weeklyWorkflow, /AUTOMATION_BRANCH: automation\/weekly-discovery/);
assert.match(weeklyWorkflow, /AI_BUDGET_LIMIT: "0\.50"/);
assert.match(weeklyWorkflow, /MAX_AUTO_APPROVE: "3"/);
assert.match(weeklyWorkflow, /cancel-in-progress: false/);
assert.match(weeklyWorkflow, /run: pnpm discover/);
assert.match(weeklyWorkflow, /run: pnpm evaluate/);
assert.match(weeklyWorkflow, /run: pnpm approve --auto-collect/);
assert.match(nightlyWorkflow, /cron: "0 3 \* \* \*"/);
assert.match(discoverySource, /const MAX_PACKAGES_PER_CATEGORY = 12;/);
assert.match(discoverySource, /const DEFAULT_MAX_CANDIDATES = 30;/);
assert.match(evaluationSource, /const MIN_SCORE = 70;/);
assert.match(evaluationSource, /const DEFAULT_MAX_APPROVE = 3;/);
assert.match(
  openAiSource,
  /AI_MODEL = process\.env\.AI_MODEL \?\? "google\/gemini-2\.5-flash-lite"/
);
assert.match(openAiSource, /if \(e instanceof BudgetExceededError\) throw e;/);
assert.match(openAiSource, /return await callModel\([\s\S]*FALLBACK_MODEL\);/);
assert.match(approvalSource, /\[ERROR\] Seed failed/);
assert.ok(
  approvalSource.indexOf("[ERROR] Seed failed") <
    approvalSource.indexOf('writeStepOutput("data_ready"'),
  "The docs must preserve the swallowed seed failure warning"
);
assert.equal(modelConfig.models.evaluate.model, "openai/gpt-4.1");

for (const guide of [englishGuide]) {
  for (const requiredText of [
    "Monday 06:00 UTC",
    "automation/weekly-discovery",
    "google/gemini-2.5-flash-lite",
    "openai/gpt-4.1",
    "70/100",
    "MAX_AUTO_APPROVE=3",
    "12",
    "30",
    "pnpm discover",
    "pnpm evaluate",
    "pnpm approve --auto-collect",
    "gh pr list",
    "gh pr diff",
    "gh pr checks",
    "gh pr merge --squash",
    "[ERROR] Seed failed",
    "gh run view <run-id> --log",
    "03:00 UTC",
  ]) {
    assert.ok(guide.includes(requiredText), `Missing auto-growth contract: ${requiredText}`);
  }

  assert.doesNotMatch(guide, /GPT-4o-mini/i);
  assert.doesNotMatch(guide, /38 (?:categories|kategori)/i);
  assert.doesNotMatch(guide, /last publish must be within 2 years/i);
}

assert.match(englishGuide, /AI evaluates and approves candidates automatically/i);
assert.match(englishGuide, /open automation PR exists[\s\S]*entire run is skipped/i);
assert.match(englishGuide, /not a database or deployment gate/i);
assert.match(englishGuide, /closing the PR does not roll back/i);
assert.match(englishGuide, /primary failure[\s\S]*fallback/i);
assert.match(englishGuide, /running workflow[\s\S]*pending run/i);
assert.match(englishGuide, /green checks[\s\S]*do not prove/i);
assert.doesNotMatch(englishGuide, /change [`"]decision[`"]/i);
