import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const repoRoot = resolve(import.meta.dirname, "../..");
const packageJson = JSON.parse(readFileSync(resolve(repoRoot, "package.json"), "utf8")) as {
  scripts: Record<string, string>;
};

assert.equal(packageJson.scripts.test, "tsx scripts/run-tests.ts");
assert.equal(packageJson.scripts["test:list"], "tsx scripts/run-tests.ts --list");
assert.equal(packageJson.scripts["test:ci"], "tsx scripts/run-tests.ts --ci");

const legacyTestScripts = Object.keys(packageJson.scripts).filter(
  (name) => name.startsWith("test:") && !["test:list", "test:ci"].includes(name)
);
assert.deepEqual(legacyTestScripts, []);

const listOutput = execFileSync("pnpm", ["exec", "tsx", "scripts/run-tests.ts", "--list"], {
  cwd: repoRoot,
  encoding: "utf8",
});
const packageManagerSeparatedListOutput = execFileSync(
  "pnpm",
  ["exec", "tsx", "scripts/run-tests.ts", "--", "--list"],
  {
    cwd: repoRoot,
    encoding: "utf8",
  }
);

assert.match(listOutput, /csp/);
assert.match(listOutput, /prompt-safety/);
assert.match(listOutput, /ai-content-shape/);
assert.match(listOutput, /feedback-widget/);
assert.match(listOutput, /ai-bakeoff\s+manual/);
assert.match(packageManagerSeparatedListOutput, /csp/);
