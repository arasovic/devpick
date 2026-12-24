import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequestThrottle } from "../lib/api";
import {
  assessDownloadCoverage,
  getCombinedDownloadRange,
  getDownloadCollectionFailure,
  getLastCompletedMonthlyDownloadRange,
  getLastYearDownloadRange,
  sliceDownloadRange,
} from "../lib/collect/npm-downloads";
import { writeStepOutput } from "../lib/step-summary";
import { parseNpmPackageDates } from "../lib/external-schemas";
import { readTopLevelJsonField } from "../lib/collect/npm-package-dates";

function rangeDays(start: string, end: string) {
  const rows = [];
  const current = new Date(`${start}T00:00:00.000Z`);
  const last = new Date(`${end}T00:00:00.000Z`);

  while (current <= last) {
    rows.push({ day: current.toISOString().slice(0, 10), downloads: 100 });
    current.setUTCDate(current.getUTCDate() + 1);
  }

  return rows;
}

const lastYearRange = getLastYearDownloadRange(new Date("2026-07-11T03:00:00.000Z"));
assert.deepEqual(lastYearRange, { start: "2025-07-11", end: "2026-07-10" });

const completeRows = rangeDays(lastYearRange.start, lastYearRange.end);
assert.deepEqual(assessDownloadCoverage(completeRows, lastYearRange), {
  complete: true,
  expectedDays: 365,
  receivedDays: 365,
  firstDay: "2025-07-11",
  lastDay: "2026-07-10",
});

assert.deepEqual(assessDownloadCoverage(completeRows.slice(0, -1), lastYearRange), {
  complete: false,
  expectedDays: 365,
  receivedDays: 364,
  firstDay: "2025-07-11",
  lastDay: "2026-07-09",
});

assert.equal(
  assessDownloadCoverage([...completeRows, completeRows[0]], lastYearRange).complete,
  false
);

const invalidCalendarRows = [...completeRows];
invalidCalendarRows[234] = { day: "2026-02-30", downloads: 100 };
assert.equal(assessDownloadCoverage(invalidCalendarRows, lastYearRange).complete, false);

const monthlyRange = getLastCompletedMonthlyDownloadRange(new Date("2026-07-11T03:00:00.000Z"));
const combinedRange = getCombinedDownloadRange(lastYearRange, monthlyRange);
assert.deepEqual(combinedRange, { start: "2025-07-01", end: "2026-07-10" });
const combinedRows = rangeDays(combinedRange.start, combinedRange.end);
assert.equal(assessDownloadCoverage(combinedRows, combinedRange).complete, true);
assert.equal(
  assessDownloadCoverage(sliceDownloadRange(combinedRows, lastYearRange), lastYearRange).complete,
  true
);
assert.equal(
  assessDownloadCoverage(sliceDownloadRange(combinedRows, monthlyRange), monthlyRange).complete,
  true
);

assert.match(
  getDownloadCollectionFailure({ packageCount: 230, dailyComplete: 225, monthlyComplete: 230 }) ??
    "",
  /daily 225\/230/
);
assert.equal(
  getDownloadCollectionFailure({ packageCount: 230, dailyComplete: 230, monthlyComplete: 230 }),
  null
);

let now = 0;
const waits: number[] = [];
const throttle = createRequestThrottle(
  1600,
  () => now,
  async (ms) => {
    waits.push(ms);
    now += ms;
  }
);

await throttle();
await throttle();
now += 100;
await throttle();
assert.deepEqual(waits, [1600, 1500]);

const collector = readFileSync("scripts/collect-npm-data.ts", "utf8");
assert.match(collector, /getDownloadCollectionFailure/);
assert.match(collector, /beforeDownloadRequest/);
assert.match(collector, /NPM_DOWNLOAD_REQUEST_INTERVAL_MS = 3000/);
assert.equal(collector.match(/await fetchDownloads\(/g)?.length, 1);
assert.match(
  collector,
  /emitWarningAnnotation\(\s*`npm registry metadata failed: \$\{name\} HTTP \$\{res\.status\}/
);
const packageDates = readFileSync("scripts/lib/collect/npm-package-dates.ts", "utf8");
assert.match(
  packageDates,
  /emitWarningAnnotation\(\s*`npm publish dates failed: \$\{name\} HTTP \$\{res\.status\}/
);
assert.match(
  collector,
  /const versionChanged = registry !== null && pkg\.latestVersion !== registry\.version;\n\s+if \(!pkg\.firstPublished \|\| !pkg\.lastPublished \|\| versionChanged\) \{\n\s+const version = registry\?\.version \?\? pkg\.latestVersion \?\? "";\n\s+const dates = await fetchPackageDates\(pkg\.name, version\)\.catch\(/
);
assert.match(
  packageDates,
  /parseNpmPackageDates\(await readTopLevelJsonField\(res, "time"\), version\)/
);
assert.match(
  collector,
  /for \(let i = 0;[\s\S]*?\n\s+}\n\s+dailyComplete\+\+;\n\n\s+const monthlyDaily/
);
assert.match(collector, /if \(monthly\.length > 0\) \{[\s\S]*?\n\s+}\n\s+monthlyComplete\+\+;/);

const approval = readFileSync("scripts/approve-packages.ts", "utf8");
assert.match(approval, /Auto-collect failed:[\s\S]*?throw err;/);
assert.match(approval, /writeStepOutput\("data_ready", "true"\)/);

const workflow = readFileSync(".github/workflows/weekly-discovery.yml", "utf8");
assert.match(workflow, /id: approve/);
assert.match(
  workflow,
  /if: \$\{\{ success\(\) && steps\.pr_state\.outputs\.run_pipeline == 'true' && steps\.approve\.outputs\.data_ready == 'true' }}/
);

const outputDirectory = mkdtempSync(join(tmpdir(), "devpick-step-output-"));
const outputPath = join(outputDirectory, "github-output.txt");
const originalOutputPath = process.env.GITHUB_OUTPUT;
process.env.GITHUB_OUTPUT = outputPath;
writeStepOutput("data_ready", "true");
assert.equal(readFileSync(outputPath, "utf8"), "data_ready=true\n");
if (originalOutputPath == null) delete process.env.GITHUB_OUTPUT;
else process.env.GITHUB_OUTPUT = originalOutputPath;
rmSync(outputDirectory, { recursive: true });

const packumentDates = parseNpmPackageDates(
  await readTopLevelJsonField(
    new Response(
      JSON.stringify({
        name: "example",
        versions: { "1.0.0": { time: "not-the-top-level-field" } },
        time: {
          created: "2020-01-01T00:00:00.000Z",
          "1.0.0": "2020-01-01T00:00:00.000Z",
          modified: "2026-12-01T00:00:00.000Z",
        },
        readme: "x".repeat(10_000),
      })
    ),
    "time"
  ),
  "1.0.0"
);
assert.equal(packumentDates.firstPublished.toISOString(), "2020-01-01T00:00:00.000Z");
assert.equal(packumentDates.lastPublished.toISOString(), "2020-01-01T00:00:00.000Z");

function chunkedResponse(text: string, chunkSize: number): Response {
  const bytes = new TextEncoder().encode(text);
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
          controller.enqueue(bytes.slice(offset, offset + chunkSize));
        }
        controller.close();
      },
    })
  );
}

const packumentReadme = 'Ünïcode "quoted" \\ path, {braces} [brackets] and "readme": inside text';
const packument = JSON.stringify({
  name: "pkg",
  description: 'mentions "readme": "decoy"',
  versions: {
    "1.0.0": { readme: "version decoy", nested: [{ readme: "deep decoy" }] },
    "2.0.0": { "readme-extra": "x".repeat(200) },
  },
  readmeFilename: "README.md",
  readme: packumentReadme,
  users: { readme: true },
});
for (const chunkSize of [1, 2, 3, 7, 64, packument.length]) {
  assert.deepEqual(
    await readTopLevelJsonField(chunkedResponse(packument, chunkSize), "readme", 200),
    { readme: packumentReadme },
    `chunk size ${chunkSize}`
  );
}
assert.ok(new TextEncoder().encode(packument).byteLength > 200);
await assert.rejects(
  readTopLevelJsonField(chunkedResponse(packument, 16), "readme", 20),
  /response_too_large/
);
assert.deepEqual(
  await readTopLevelJsonField(
    chunkedResponse(JSON.stringify({ versions: { "1.0.0": { readme: "decoy" } } }), 5),
    "readme"
  ),
  {}
);
assert.deepEqual(
  await readTopLevelJsonField(chunkedResponse('{"readme": {"a": [1, 2]} , "b": 1}', 4), "readme"),
  { readme: { a: [1, 2] } }
);
await assert.rejects(
  readTopLevelJsonField(chunkedResponse(packument.slice(0, -1), 32), "readme"),
  SyntaxError
);
await assert.rejects(readTopLevelJsonField(new Response(""), "readme"), SyntaxError);
assert.match(collector, /dependencyCount: registry\.dependencyCount,/);
