import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createDbWarmup } from "../../src/lib/db-warmup";

const entrypoints = [
  { file: "scripts/collect-npm-data.ts" },
  { file: "scripts/collect-github-data.ts" },
  { file: "scripts/collect-bundle-data.ts" },
  { file: "scripts/collect-bundle-local.ts", indirectDbAccess: "await getTargetPackages()" },
  {
    file: "scripts/lib/ai/ai-content-generation.ts",
    entrypoint: "export async function runAiContentGeneration()",
    indirectDbAccess: "await ensureComparisonPairs(db)",
  },
  { file: "scripts/audit-comparisons.ts" },
  { file: "scripts/seed.ts" },
  { file: "scripts/discover-packages.ts" },
];

function findAll(source: string, pattern: RegExp): number[] {
  return [...source.matchAll(pattern)].map((match) => match.index);
}

for (const { file, entrypoint, indirectDbAccess } of entrypoints) {
  const source = readFileSync(file, "utf8");
  const mainStart = source.indexOf(entrypoint ?? "async function main()");
  const mainEnd = entrypoint ? source.length : source.lastIndexOf("main().catch");
  const mainBody = source.slice(mainStart, mainEnd);
  const warmupCall = mainBody.indexOf("warmupDb()");
  const dbAccesses = [...findAll(mainBody, /\bdb\s*\./g), ...findAll(mainBody, /\bsql\s*`/g)];
  if (indirectDbAccess) dbAccesses.push(mainBody.indexOf(indirectDbAccess));
  const firstDbAccess = Math.min(...dbAccesses.filter((index) => index >= 0));

  assert.notEqual(mainStart, -1, `${file}: main function missing`);
  assert.notEqual(mainEnd, -1, `${file}: main invocation missing`);
  assert.ok(Number.isFinite(firstDbAccess), `${file}: DB access missing from main`);
  assert.ok(warmupCall >= 0, `${file}: warmup missing from main`);
  assert.ok(warmupCall < firstDbAccess, `${file}: warmup must precede first DB access`);
}

assert.match(readFileSync("src/lib/db.ts", "utf8"), /export const sql = neon/);

const buildData = readFileSync("src/lib/build-data.ts", "utf8");
const readDatabase = buildData.slice(buildData.indexOf("async function readDatabase()"));
assert.ok(readDatabase.indexOf("await warmupDb()") >= 0);
assert.ok(readDatabase.indexOf("await warmupDb()") < readDatabase.search(/\bdb\s*\./));

let queryCalls = 0;
let releaseQuery: (() => void) | undefined;
const concurrentWarmup = createDbWarmup(
  async () => {
    queryCalls++;
    await new Promise<void>((resolve) => {
      releaseQuery = resolve;
    });
  },
  async () => undefined
);
const firstWarmup = concurrentWarmup();
const secondWarmup = concurrentWarmup();
assert.equal(queryCalls, 1);
releaseQuery?.();
await Promise.all([firstWarmup, secondWarmup]);
await concurrentWarmup();
assert.equal(queryCalls, 1);

let shouldFail = true;
let retryCalls = 0;
const retryableWarmup = createDbWarmup(
  async () => {
    retryCalls++;
    if (shouldFail) throw new Error("unavailable");
  },
  async () => undefined
);
await assert.rejects(retryableWarmup(), /Database warmup failed after 3 retries/);
assert.equal(retryCalls, 4);
shouldFail = false;
await retryableWarmup();
assert.equal(retryCalls, 5);
