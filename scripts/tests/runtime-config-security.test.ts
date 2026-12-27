import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseBudgetLimit } from "../lib/ai/openai";

const packageJson = JSON.parse(readFileSync("package.json", "utf8")) as {
  engines?: { node?: string };
};
const pinnedNode = readFileSync(".node-version", "utf8").trim();
assert.match(pinnedNode, /^\d+\.\d+\.\d+$/);
const [pinnedNodeMajor] = pinnedNode.split(".");
assert.equal(packageJson.engines?.node, `>=22.23.4 <${Number(pinnedNodeMajor) + 1}`);

for (const workflowFile of [
  ".github/workflows/ci.yml",
  ".github/workflows/nightly-update.yml",
  ".github/workflows/weekly-discovery.yml",
]) {
  assert.match(
    readFileSync(workflowFile, "utf8"),
    new RegExp(`node-version: ${pinnedNodeMajor}\\b`)
  );
}

const nightly = readFileSync(".github/workflows/nightly-update.yml", "utf8");
const envExample = readFileSync(".env.example", "utf8");
assert.match(nightly, /AI_BUDGET_LIMIT: "1\.50"/);
assert.match(envExample, /^AI_BUDGET_LIMIT=1\.50$/m);
assert.match(
  nightly.slice(
    nightly.indexOf("- name: Build site"),
    nightly.indexOf("- name: Verify Markdown output")
  ),
  /PUBLIC_UMAMI_WEBSITE_ID: \$\{\{ vars\.PUBLIC_UMAMI_WEBSITE_ID \}\}/
);

assert.equal(parseBudgetLimit(undefined), 1.5);
assert.equal(parseBudgetLimit("1.50"), 1.5);
for (const invalid of ["", "0", "-1", "invalid", "Infinity", "NaN"]) {
  assert.throws(() => parseBudgetLimit(invalid), /AI_BUDGET_LIMIT/);
}

assert.equal(
  process.versions.node.split(".")[0],
  pinnedNodeMajor,
  `Tests must run on Node ${pinnedNodeMajor}`
);
