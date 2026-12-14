import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workflow = readFileSync(".github/workflows/weekly-discovery.yml", "utf8");

assert.match(workflow, /permissions:\n  contents: read\n  pull-requests: read/);
assert.doesNotMatch(workflow, /timeout-minutes: 15\n    env:\n      GH_TOKEN:/);

const jobStart = workflow.indexOf("discover-and-approve:");
const stepsStart = workflow.indexOf("\n    steps:", jobStart);
const jobHeader = workflow.slice(jobStart, stepsStart);
assert.match(jobHeader, /AUTOMATION_BRANCH: automation\/weekly-discovery/);
assert.match(
  jobHeader,
  /GIT_CONFIG_COUNT: "1"\n      GIT_CONFIG_KEY_0: init\.defaultBranch\n      GIT_CONFIG_VALUE_0: main/
);
assert.match(
  workflow,
  /uses: actions\/checkout@[a-f0-9]+[^\n]*\n        with:\n          ref: main\n          persist-credentials: false/
);

const prStateStart = workflow.indexOf("- name: Check automation PR state");
const discoverStart = workflow.indexOf("- name: Discover packages");
assert.ok(prStateStart >= 0);
assert.ok(prStateStart < discoverStart);

assert.match(workflow, /id: pr_state/);
assert.match(workflow, /gh pr list --base main --head "\$AUTOMATION_BRANCH" --state open/);
assert.equal(
  workflow
    .match(/gh pr list [^\n]*/g)
    ?.every((call) => call.includes("select(.isCrossRepository | not)")),
  true
);
assert.match(workflow, /run_pipeline=false/);
assert.match(workflow, /run_pipeline=true/);

const prStateBody = workflow.slice(prStateStart, discoverStart);
assert.match(prStateBody, /GH_TOKEN: \$\{\{ github\.token \}\}/);
assert.match(
  prStateBody,
  /run_pipeline=false" >> "\$GITHUB_OUTPUT"\n\s+echo "::error [^\n]*\n\s+exit 1/
);

for (const nextStep of ["Evaluate candidates (AI)", "Approve selected packages"]) {
  const stepStart = workflow.indexOf(`- name: ${nextStep}`);
  const stepBody = workflow.slice(stepStart, workflow.indexOf("\n      - name:", stepStart + 1));
  assert.match(stepBody, /if: \$\{\{ steps\.pr_state\.outputs\.run_pipeline == 'true' \}\}/);
}

const approvalStart = workflow.indexOf("- name: Approve selected packages");
const approvalBody = workflow.slice(
  approvalStart,
  workflow.indexOf("\n      - name:", approvalStart + 1)
);
assert.match(approvalBody, /run: pnpm approve --prepare-pr/);
assert.doesNotMatch(approvalBody, /--auto-collect/);
assert.doesNotMatch(approvalBody, /GITHUB_TOKEN/);

const discoverBody = workflow.slice(
  discoverStart,
  workflow.indexOf("\n      - name:", discoverStart + 1)
);
assert.match(discoverBody, /if: \$\{\{ steps\.pr_state\.outputs\.run_pipeline == 'true' \}\}/);

const publishStart = workflow.indexOf("- name: Publish automation PR");
assert.ok(publishStart >= 0);
const publishBody = workflow.slice(publishStart);
assert.match(
  publishBody,
  /if: \$\{\{ success\(\) && steps\.pr_state\.outputs\.run_pipeline == 'true' && steps\.approve\.outputs\.data_ready == 'true' \}\}/
);
assert.match(publishBody, /git switch -c "\$AUTOMATION_BRANCH"/);
assert.match(publishBody, /git diff --staged --quiet/);
assert.match(publishBody, /git push --force-with-lease origin HEAD:"\$AUTOMATION_BRANCH"/);
assert.match(publishBody, /GH_TOKEN: \$\{\{ secrets\.AUTOMATION_PR_TOKEN \}\}/);
assert.doesNotMatch(publishBody, /github\.token/);
assert.match(publishBody, /if \[ -z "\$GH_TOKEN" \]; then\n\s+echo "::error [^\n]*\n\s+exit 1/);
assert.match(publishBody, /gh auth setup-git/);
assert.match(publishBody, /gh pr create/);
assert.match(
  publishBody,
  /git add data\/seed-packages\.json data\/candidates\.json data\/blocklist\.json/
);
assert.match(publishBody, /--base main/);
assert.match(publishBody, /--head "\$AUTOMATION_BRANCH"/);
assert.match(publishBody, /if ! gh pr create[\s\S]*?if \[ -z "\$OPEN_PR" \]; then\n\s+exit 1/);

const publishPrChecks = publishBody.match(/gh pr list --base main --head "\$AUTOMATION_BRANCH"/g);
assert.equal(publishPrChecks?.length, 2);
assert.ok(publishBody.indexOf('-z "$GH_TOKEN"') < publishBody.indexOf("gh auth setup-git"));
assert.ok(publishBody.indexOf("gh auth setup-git") < publishBody.indexOf("git ls-remote"));
assert.ok(publishBody.indexOf("git diff --staged --quiet") < publishBody.indexOf("git push"));
assert.ok(publishBody.indexOf("git push") < publishBody.indexOf("gh pr create"));

assert.doesNotMatch(workflow, /git pull --rebase origin main/);
assert.doesNotMatch(workflow, /^\s*git push\s*$/m);
assert.doesNotMatch(workflow, /git push[^\n]*(?:HEAD:)?main/);
