import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const englishGuide = readFileSync("docs/auto-growth.md", "utf8");
const weeklyWorkflow = readFileSync(".github/workflows/weekly-discovery.yml", "utf8");
const nightlyWorkflow = readFileSync(".github/workflows/nightly-update.yml", "utf8");
const discoverySource = readFileSync("scripts/discover-packages.ts", "utf8");
const evaluationSource = readFileSync("scripts/evaluate-candidates.ts", "utf8");
const openAiSource = readFileSync("scripts/lib/openai.ts", "utf8");
const modelConfig = JSON.parse(readFileSync("data/ai-overrides.json", "utf8"));

assert.match(weeklyWorkflow, /cron: "0 6 \* \* 1"/);
assert.match(weeklyWorkflow, /AUTOMATION_BRANCH: automation\/weekly-discovery/);
assert.match(weeklyWorkflow, /AI_BUDGET_LIMIT: "0\.50"/);
assert.match(weeklyWorkflow, /MAX_AUTO_APPROVE: "3"/);
assert.match(weeklyWorkflow, /run: pnpm discover/);
assert.match(weeklyWorkflow, /run: pnpm evaluate/);
assert.match(weeklyWorkflow, /run: pnpm approve --prepare-pr/);
assert.doesNotMatch(weeklyWorkflow, /run: pnpm approve --auto-collect/);

assert.match(nightlyWorkflow, /cron: "0 3 \* \* \*"/);
assert.match(nightlyWorkflow, /pull_request:\n    branches: \[main\]\n    types: \[closed\]/);
assert.match(
  nightlyWorkflow,
  /- name: Seed catalog\n        if: \$\{\{ github\.event_name == 'pull_request'[\s\S]*run: pnpm seed -- --names="\$PROMOTION_NAMES"/
);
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
    "pnpm approve --prepare-pr",
    "gh pr list",
    "gh pr diff",
    "gh pr checks",
    "gh pr merge --squash",
    "gh run view <run-id> --log-failed",
    "gh run rerun <run-id>",
    "03:00 UTC",
    "queue: max",
    "pull_request_target",
  ]) {
    assert.ok(guide.includes(requiredText), `Missing auto-growth contract: ${requiredText}`);
  }

  assert.doesNotMatch(guide, /GPT-4o-mini/i);
  assert.doesNotMatch(guide, /not a database or deployment gate/i);
  assert.doesNotMatch(guide, /seed failure is logged and swallowed/i);
}

assert.match(englishGuide, /AI evaluates and approves candidates automatically/i);
assert.match(englishGuide, /open automation PR exists[\s\S]*entire run is skipped/i);
assert.match(englishGuide, /automation PR is the production gate/i);
assert.match(englishGuide, /does not seed package\/category rows[\s\S]*collect package metrics/i);
assert.match(englishGuide, /Closing an automation PR without merging[\s\S]*remain excluded/i);
assert.match(englishGuide, /non-budget primary failure[\s\S]*fallback/i);
assert.match(englishGuide, /seed failure[\s\S]*stops downstream steps/i);
assert.match(englishGuide, /rerunning the old job[\s\S]*original event SHA/i);
