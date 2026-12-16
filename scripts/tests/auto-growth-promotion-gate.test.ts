import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const weekly = readFileSync(".github/workflows/weekly-discovery.yml", "utf8");
const nightly = readFileSync(".github/workflows/nightly-update.yml", "utf8");
const approval = readFileSync("scripts/approve-packages.ts", "utf8");
const validator = readFileSync("scripts/validate-seed-promotion.ts", "utf8");
const finalization = readFileSync("scripts/lib/candidate-decision-finalization.ts", "utf8");
const closeFinalization = readFileSync("scripts/finalize-closed-candidates.ts", "utf8");
const statusPersistence = readFileSync("scripts/lib/candidate-status-persistence.ts", "utf8");
const seedSource = readFileSync("scripts/seed.ts", "utf8");

assert.match(weekly, /run: pnpm approve --prepare-pr/);
assert.doesNotMatch(weekly, /run: pnpm approve --auto-collect/);
assert.doesNotMatch(weekly, /run: pnpm seed/);
assert.doesNotMatch(weekly, /run: pnpm collect:(?:npm|github)/);
assert.match(
  weekly,
  /git add data\/seed-packages\.json data\/candidates\.json data\/blocklist\.json/
);
assert.match(
  weekly,
  /if: \$\{\{ success\(\) && steps\.pr_state\.outputs\.run_pipeline == 'true' && steps\.approve\.outputs\.data_ready == 'true' \}\}/
);

assert.match(nightly, /pull_request:\n    branches: \[main\]\n    types: \[closed\]/);
assert.doesNotMatch(nightly, /pull_request_target/);
assert.match(
  nightly,
  /github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main'/
);
assert.match(
  nightly,
  /github\.event_name == 'pull_request'[\s\S]*github\.event\.pull_request\.base\.ref == 'main'[\s\S]*github\.event\.pull_request\.head\.ref == 'automation\/weekly-discovery'[\s\S]*github\.event\.pull_request\.head\.repo\.full_name == github\.repository/
);
assert.match(
  nightly,
  /github\.event\.pull_request\.merged == true && github\.event\.pull_request\.merge_commit_sha \|\| github\.event\.pull_request\.head\.sha/
);
assert.match(nightly, /persist-credentials: false/);
assert.doesNotMatch(nightly, /^  actions: write$/m);
assert.match(
  nightly,
  /GIT_CONFIG_COUNT: "1"\n      GIT_CONFIG_KEY_0: init\.defaultBranch\n      GIT_CONFIG_VALUE_0: main/
);

const scopeStart = nightly.indexOf("- name: Validate automation PR scope");
const checkoutStart = nightly.indexOf("- name: Checkout");
const scopeBody = nightly.slice(scopeStart, checkoutStart);
assert.match(
  scopeBody,
  /CHANGED_FILE_COUNT: \$\{\{ github\.event\.pull_request\.changed_files \}\}/
);
assert.match(scopeBody, /\[ "\$CHANGED_FILE_COUNT" -gt 3 \]/);
assert.match(scopeBody, /JSON\.parse\(process\.env\.FILES_JSON\)/);
assert.match(scopeBody, /files\.length !== expectedCount/);
assert.match(
  scopeBody,
  /const allowedPaths = new Set\(\[\n\s+"data\/seed-packages\.json",\n\s+"data\/candidates\.json",\n\s+"data\/blocklist\.json"\n\s+\]\)/
);
assert.match(scopeBody, /\[file\.filename, file\.previous_filename\]/);
assert.match(scopeBody, /!allowedPaths\.has\(path\)/);

assert.match(nightly, /id: promotion/);
assert.match(
  nightly,
  /- name: Validate seed promotion\n        id: promotion\n        if: \$\{\{ github\.event_name == 'pull_request' && github\.event\.pull_request\.merged == true \}\}/
);
assert.match(
  nightly,
  /- name: Finalize closed candidate batch\n        if: \$\{\{ github\.event_name == 'pull_request' && github\.event\.pull_request\.merged == false \}\}[\s\S]*run: pnpm finalize:closed-candidates/
);
assert.match(closeFinalization, /buildClosedCandidateDecisionFinalization/);
assert.match(closeFinalization, /closed PR finalization did not match every candidate decision/);
assert.match(nightly, /pnpm validate:seed-promotion -- --base-ref "\$BASE_REF"/);
assert.match(validator, /buildCandidateDecisionFinalization\(candidateReport, new Date\(\)\)/);
assert.match(
  validator,
  /assertApprovedPackagesMatchSeed\(finalization\.approvedTargets, categoryDeltas\)/
);
assert.match(validator, /getSeedPromotionCategoryDeltas\(baseSeed, currentSeed\)/);
assert.match(validator, /candidate decision finalization did not match every report row/);
assert.match(validator, /Candidate decisions finalized/);
assert.match(finalization, /Candidate decision report must contain unique package names/);
assert.match(validator, /writeStepOutput\("promote", "false"\)/);
assert.match(validator, /writeStepOutput\("promote", "true"\)/);
assert.match(validator, /writeStepOutput\("names", addedPackages\.join\(","\)\)/);

const productionCondition =
  /if: \$\{\{ github\.event_name != 'pull_request' \|\| steps\.promotion\.outputs\.promote == 'true' \}\}/;
for (const stepName of [
  "Collect npm data",
  "Collect GitHub data",
  "Collect bundle size data (remote APIs)",
  "Collect bundle size data (local esbuild fallback)",
  "Generate AI content",
  "Audit and fix metric violations",
  "Build site",
  "Verify Markdown output",
  "Deploy to Cloudflare Pages",
]) {
  const stepStart = nightly.indexOf(`- name: ${stepName}`);
  const stepEnd = nightly.indexOf("\n      - name:", stepStart + 1);
  assert.match(nightly.slice(stepStart, stepEnd), productionCondition);
}

const promotionCacheStart = nightly.indexOf("- name: Restore OG cache for promotion");
const promotionCacheEnd = nightly.indexOf("\n      - name:", promotionCacheStart + 1);
const promotionCacheStep = nightly.slice(promotionCacheStart, promotionCacheEnd);
assert.match(
  promotionCacheStep,
  /if: \$\{\{ github\.event_name == 'pull_request' && steps\.promotion\.outputs\.promote == 'true' \}\}/
);
assert.match(
  promotionCacheStep,
  /uses: actions\/cache\/restore@27d5ce7f107fe9357f9df03efb73ab90386fccae/
);
assert.doesNotMatch(promotionCacheStep, /uses: actions\/cache@/);

const scheduledCacheStart = nightly.indexOf("- name: Restore and save OG cache");
const scheduledCacheEnd = nightly.indexOf("\n      - name:", scheduledCacheStart + 1);
const scheduledCacheStep = nightly.slice(scheduledCacheStart, scheduledCacheEnd);
assert.match(scheduledCacheStep, /if: \$\{\{ github\.event_name != 'pull_request' \}\}/);
assert.match(scheduledCacheStep, /uses: actions\/cache@27d5ce7f107fe9357f9df03efb73ab90386fccae/);

const seedStepStart = nightly.indexOf("- name: Seed catalog");
const seedStepEnd = nightly.indexOf("\n      - name:", seedStepStart + 1);
const seedStep = nightly.slice(seedStepStart, seedStepEnd);
assert.match(
  seedStep,
  /if: \$\{\{ github\.event_name == 'pull_request' && steps\.promotion\.outputs\.promote == 'true' \}\}/
);
assert.match(seedStep, /run: pnpm seed -- --names="\$PROMOTION_NAMES"/);
assert.match(seedStep, /PROMOTION_NAMES: \$\{\{ steps\.promotion\.outputs\.names \}\}/);

const orderedSteps = [
  "Seed catalog",
  "Collect npm data",
  "Collect GitHub data",
  "Collect bundle size data (remote APIs)",
  "Collect bundle size data (local esbuild fallback)",
  "Generate AI content",
  "Audit and fix metric violations",
  "Build site",
  "Verify Markdown output",
  "Deploy to Cloudflare Pages",
  "Notify IndexNow",
];
for (let index = 1; index < orderedSteps.length; index++) {
  assert.ok(
    nightly.indexOf(`- name: ${orderedSteps[index - 1]}`) <
      nightly.indexOf(`- name: ${orderedSteps[index]}`)
  );
}

for (const workflow of [weekly, nightly]) {
  assert.match(
    workflow,
    /concurrency:\n  group: db-writer\n  cancel-in-progress: false\n  queue: max/
  );
}

assert.match(approval, /runApprovalProduction\(/);
assert.match(approval, /buildCandidateStatusUpdates\(/);
assert.match(approval, /if \(!preparePr\) \{/);
assert.match(approval, /Prepared: data\/candidates\.json/);
assert.match(
  readFileSync("scripts/lib/candidate-status-updates.ts", "utf8"),
  /Candidate decisions must contain unique package names/
);
assert.match(approval, /persistCandidateStatusUpdates\(/);
assert.match(statusPersistence, /WITH payload AS \(/);
assert.match(statusPersistence, /JOIN payload ON payload\.name = candidates\.name/);
assert.match(statusPersistence, /candidates\.batch_id = payload\.revision/);
assert.match(statusPersistence, /payload\.allow_closed_discard_transition/);
assert.match(statusPersistence, /candidates\.reject_reason = 'pr_closed_unmerged'/);
assert.match(
  statusPersistence,
  /AND \(SELECT count FROM matched\) = \(SELECT count\(\*\) FROM payload\)/
);
assert.match(statusPersistence, /updateResult\.rows\.length !== updates\.length/);
assert.doesNotMatch(approval, /\.update\(candidates\)/);
assert.ok(
  approval.indexOf("const updatedCount = await persistCandidateStatusUpdates") <
    approval.indexOf("writeFileSync(pendingSeedWrite.path")
);
assert.match(seedSource, /await db\.batch\(\[/);
assert.match(seedSource, /selectSeedPackageNames\(allPackageNames, args\)/);
assert.match(seedSource, /buildSeedLinkRows\(seedData\.categories, selectedPackageNames\)/);
assert.match(seedSource, /AS payload\(package_name text, category_slug text\)/);
assert.match(seedSource, /const scoped = args\.some/);
assert.match(seedSource, /ON CONFLICT \(slug\) DO NOTHING/);
assert.match(seedSource, /ON CONFLICT \(slug\) DO UPDATE/);
assert.equal(seedSource.match(/INSERT INTO/g)?.length, 5);
assert.doesNotMatch(seedSource, /await db\s*\.insert/);

for (const stepName of [
  "Install pinned npm for local bundle measurement",
  "Collect bundle size data (local esbuild fallback)",
]) {
  const stepStart = nightly.indexOf(`- name: ${stepName}`);
  const stepEnd = nightly.indexOf("\n      - name:", stepStart + 1);
  assert.match(nightly.slice(stepStart, stepEnd), /continue-on-error: true/);
}
assert.equal(nightly.match(/continue-on-error/g)?.length, 2);
assert.doesNotMatch(nightly, /run:[^\n]*\|\| true/);
assert.doesNotMatch(nightly, /if: always\(\)/);
