import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseBudgetLimit } from "../lib/openai";

const packageJson = JSON.parse(readFileSync("package.json", "utf8")) as {
  engines?: { node?: string };
};
assert.equal(readFileSync(".node-version", "utf8"), "22\n");
assert.equal(packageJson.engines?.node, "22.x");

for (const workflowFile of [
  ".github/workflows/nightly-update.yml",
  ".github/workflows/weekly-discovery.yml",
  ".github/workflows/weekly-bundle-local.yml",
]) {
  assert.match(readFileSync(workflowFile, "utf8"), /node-version: 22/);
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

assert.equal(Number(process.versions.node.split(".")[0]), 22, "Tests must run on Node 22");
