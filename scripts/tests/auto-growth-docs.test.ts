import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const englishGuide = readFileSync("docs/auto-growth.md", "utf8");
const weeklyWorkflow = readFileSync(".github/workflows/weekly-discovery.yml", "utf8");
const nightlyWorkflow = readFileSync(".github/workflows/nightly-update.yml", "utf8");
const discoverySource = readFileSync("scripts/discover-packages.ts", "utf8");
const targetingSource = readFileSync("scripts/lib/discovery-targeting.ts", "utf8");
const evaluationSource = readFileSync("scripts/evaluate-candidates.ts", "utf8");
const evaluationSelectionSource = readFileSync("scripts/lib/evaluation-selection.ts", "utf8");
const promotionSource = readFileSync("scripts/validate-seed-promotion.ts", "utf8");
const closeFinalizationSource = readFileSync("scripts/finalize-closed-candidates.ts", "utf8");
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
assert.match(discoverySource, /createDiscoveryTargetPlan/);
assert.match(discoverySource, /roundRobinByCategory/);
assert.match(targetingSource, /MAX_PACKAGES_PER_CATEGORY = 12/);
assert.match(targetingSource, /DEFAULT_DISCOVERY_CATEGORY_BUDGET = 12/);
assert.match(targetingSource, /DEFAULT_DISCOVERY_DETAIL_BUDGET = 60/);
assert.match(targetingSource, /MAX_DISCOVERY_SEARCH_TERMS_PER_CATEGORY = 2/);
assert.match(discoverySource, /findCompleteAdoptionWindow/);
assert.match(discoverySource, /\.values\(dbRows\)/);
assert.match(discoverySource, /\.returning\(\{ name: candidates\.name \}\)/);
assert.match(
  discoverySource,
  /candidate discovery write did not persist every classified candidate/
);
assert.doesNotMatch(discoverySource, /for \(const row of dbRows\)/);
assert.match(evaluationSelectionSource, /export const MIN_SCORE = 70;/);
assert.match(evaluationSelectionSource, /export const DEFAULT_MAX_APPROVE = 3;/);
assert.match(evaluationSource, /jsonb_to_recordset/);
assert.match(evaluationSource, /candidates\.status = 'pending'/);
assert.match(evaluationSource, /did not match every pending candidate/);
assert.match(promotionSource, /buildCandidateDecisionFinalization/);
assert.match(promotionSource, /assertApprovedPackagesMatchSeed/);
assert.match(promotionSource, /getSeedPromotionCategoryDeltas/);
assert.match(promotionSource, /Candidate decisions finalized/);
assert.match(closeFinalizationSource, /buildClosedCandidateDecisionFinalization/);
assert.match(closeFinalizationSource, /persistCandidateStatusUpdates/);
assert.match(evaluationSource, /const evaluationRevision = `eval:\$\{randomUUID\(\)\}`/);
assert.match(evaluationSource, /batch_id = payload\.revision/);
assert.match(evaluationSource, /await callModel\(/);
assert.match(evaluationSelectionSource, /export const MAX_CANDIDATES_PER_CALL = 20;/);
assert.match(evaluationSource, /createEvaluationResponseSchema\(new Set\(chunkNames\)/);
assert.doesNotMatch(openAiSource, /AI_MODEL|FALLBACK_MODEL|generateJSON/);
assert.match(discoverySource, /const classificationModel = resolveModel\(\);/);
assert.match(discoverySource, /categoryClassificationSchema,\n\s+classificationModel\n/);
assert.match(discoverySource, /\| AI errors \| \$\{aiErrors\} \|/);
assert.match(
  discoverySource,
  /Discovery AI classification failed for \$\{aiErrors\} of \$\{aiProcessed\}/
);
assert.match(
  discoverySource,
  /if \(aiErrors > 0 && aiErrors === aiProcessed\) \{\n\s+throw new Error/
);
assert.equal(modelConfig.models.evaluate.model, "openai/gpt-6-sol");

for (const guide of [englishGuide]) {
  for (const requiredText of [
    "Monday 06:00 UTC",
    "automation/weekly-discovery",
    "openai/gpt-6-luna",
    "openai/gpt-6-sol",
    "70/100",
    "MAX_AUTO_APPROVE=3",
    "12",
    "24",
    "60",
    "30",
    "pnpm discover",
    "pnpm evaluate",
    "pnpm approve --prepare-pr",
    "AUTOMATION_PR_TOKEN",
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
assert.match(englishGuide, /Closing an automation PR without merging[\s\S]*discard path/i);
assert.match(englishGuide, /leaves Neon candidate statuses pending until merge/i);
assert.match(englishGuide, /actual category coverage delta/i);
assert.match(englishGuide, /pr_closed_unmerged/i);
assert.match(englishGuide, /chunks of at most 20 per call/i);
assert.match(englishGuide, /never falls back[\s\S]*fails closed[\s\S]*stays pending/i);
assert.match(englishGuide, /seed failure[\s\S]*stops downstream steps/i);
assert.match(englishGuide, /rerunning the old job[\s\S]*original event SHA/i);
