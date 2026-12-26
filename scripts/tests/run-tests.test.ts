import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { formatTestList, parseOptions, tests } from "../run-tests.ts";

const repoRoot = resolve(import.meta.dirname, "../..");
const packageJson = JSON.parse(readFileSync(resolve(repoRoot, "package.json"), "utf8")) as {
  scripts: Record<string, string>;
};

assert.equal(packageJson.scripts.test, "tsx scripts/run-tests.ts");
assert.equal(packageJson.scripts["test:list"], "tsx scripts/run-tests.ts --list");
assert.equal(packageJson.scripts["test:ci"], "tsx scripts/run-tests.ts --ci");
assert.equal(
  packageJson.scripts["deploy:site"],
  "pnpm verify:catalog && pnpm verify:markdown && wrangler pages deploy dist --project-name=devpick --branch=main --commit-dirty=true"
);
assert.doesNotMatch(packageJson.scripts.build, /sample/i);
assert.doesNotMatch(
  readFileSync(resolve(repoRoot, ".github/workflows/nightly-update.yml"), "utf8"),
  /SAMPLE_DATA|:sample/
);
assert.equal(packageJson.scripts["deploy:mcp"], "pnpm --filter @devpick/mcp run deploy");
assert.equal(packageJson.scripts["deploy:all"], "pnpm deploy:site && pnpm deploy:mcp");
assert.doesNotMatch(packageJson.scripts["deploy:site"], /@devpick\/mcp|workers\/mcp/);

const legacyTestScripts = Object.keys(packageJson.scripts).filter(
  (name) => name.startsWith("test:") && !["test:list", "test:ci"].includes(name)
);
assert.deepEqual(legacyTestScripts, []);

const listOutput = formatTestList();
const packageManagerSeparatedListOptions = parseOptions(["--", "--list"]);

assert.match(listOutput, /csp/);
assert.match(listOutput, /prompt-safety/);
assert.match(listOutput, /ai-content-shape/);
assert.match(listOutput, /feedback-widget/);
assert.match(listOutput, /ai-bakeoff\s+manual/);
assert.equal(packageManagerSeparatedListOptions.list, true);

const testFilesOnDisk = readdirSync(resolve(repoRoot, "scripts/tests"))
  .filter((name) => /\.test\.tsx?$/.test(name))
  .map((name) => `scripts/tests/${name}`)
  .sort();
assert.deepEqual(tests.map((test) => test.file).sort(), testFilesOnDisk);
