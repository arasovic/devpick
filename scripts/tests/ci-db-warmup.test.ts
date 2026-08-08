import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createDbWarmup } from "../../src/lib/db-warmup";

const entrypoints = [
  { file: "scripts/collect-npm-data.ts" },
  { file: "scripts/collect-github-data.ts" },
  { file: "scripts/collect-bundle-data.ts" },
  { file: "scripts/collect-bundle-local.ts", indirectDbAccess: "await getTargetPackages()" },
  { file: "scripts/generate-ai-content.ts", indirectDbAccess: "await ensureComparisonPairs()" },
  { file: "scripts/audit-comparisons.ts" },
  { file: "scripts/generate-redirects.ts" },
  { file: "scripts/generate-og.ts", indirectDbAccess: "await fetchOgData()" },
  { file: "scripts/generate-sitemap-dates.ts" },
];

function findAll(source: string, pattern: RegExp): number[] {
  return [...source.matchAll(pattern)].map((match) => match.index);
}

for (const { file, indirectDbAccess } of entrypoints) {
  const source = readFileSync(file, "utf8");
  const mainStart = source.indexOf("async function main()");
  // Tolerates both a bare `main().catch(...)` tail and an entrypoint-guarded
  // `if (isEntrypoint) { main().catch(...) }` tail.
  const mainEnd = source.lastIndexOf("main().catch");
  const mainBody = source.slice(mainStart, mainEnd);
  // Tolerates both `await warmupDb()` and the lazy-import form
  // `await dbModule.warmupDb()`.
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

const dbSource = readFileSync("scripts/lib/db.ts", "utf8");
assert.match(dbSource, /export const sql = neon/);

const queriesSource = readFileSync("src/lib/queries.ts", "utf8");
const onceStart = queriesSource.indexOf("function once<T>");
const onceEnd = queriesSource.indexOf("const getCachedEnrichments", onceStart);
const onceBody = queriesSource.slice(onceStart, onceEnd);
assert.ok(onceBody.indexOf("warmupDb()") >= 0);
assert.ok(onceBody.indexOf("warmupDb()") < onceBody.indexOf(".then(fn)"));

const monthlyStart = queriesSource.indexOf("export async function getMonthlyDownloads");
const monthlyBody = queriesSource.slice(monthlyStart);
assert.ok(monthlyBody.indexOf("await warmupDb()") >= 0);
assert.ok(monthlyBody.indexOf("await warmupDb()") < monthlyBody.indexOf("await db"));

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
