import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseBudgetLimit } from "../lib/openai";

const packageJson = JSON.parse(readFileSync("package.json", "utf8")) as {
  engines?: { node?: string };
};
const pinnedNodeMajor = readFileSync(".node-version", "utf8").trim();
assert.match(pinnedNodeMajor, /^\d+$/);
assert.equal(packageJson.engines?.node, `${pinnedNodeMajor}.x`);

for (const workflowFile of [
  ".github/workflows/ci.yml",
  ".github/workflows/facts-first-generate.yml",
  ".github/workflows/facts-first-refresh.yml",
  ".github/workflows/nightly-update.yml",
  ".github/workflows/weekly-discovery.yml",
  ".github/workflows/weekly-bundle-local.yml",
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

assert.equal(parseBudgetLimit(undefined), 1.5);
assert.equal(parseBudgetLimit("1.50"), 1.5);
for (const invalid of ["", "0", "-1", "invalid", "Infinity", "NaN"]) {
  assert.throws(() => parseBudgetLimit(invalid), /AI_BUDGET_LIMIT/);
}
assert.equal(parseBudgetLimit(undefined, "AI_FACT_BUDGET_LIMIT", "0.50"), 0.5);
assert.throws(() => parseBudgetLimit("0", "AI_FACT_BUDGET_LIMIT", "0.50"), /AI_FACT_BUDGET_LIMIT/);

assert.equal(
  process.versions.node.split(".")[0],
  pinnedNodeMajor,
  `Tests must run on Node ${pinnedNodeMajor}`
);
