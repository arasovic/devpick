import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseNpmBulkDownloadRange } from "../lib/external-schemas";
import {
  NPM_BULK_DOWNLOAD_MAX_DAYS,
  NPM_BULK_DOWNLOAD_MAX_PACKAGES,
  assessDownloadCoverage,
  getCombinedDownloadRange,
  getLastCompletedMonthlyDownloadRange,
  getLastYearDownloadRange,
  mergeBulkDownloads,
  planDownloadRequests,
  sliceDownloadRange,
  splitDownloadRange,
  type DownloadRange,
} from "../lib/collect/npm-downloads";

function rangeDays(range: DownloadRange) {
  const rows = [];
  const current = new Date(`${range.start}T00:00:00.000Z`);
  const last = new Date(`${range.end}T00:00:00.000Z`);

  while (current <= last) {
    rows.push({ day: current.toISOString().slice(0, 10), downloads: 100 });
    current.setUTCDate(current.getUTCDate() + 1);
  }

  return rows;
}

function collectorRange(referenceDate: string): DownloadRange {
  const reference = new Date(referenceDate);
  return getCombinedDownloadRange(
    getLastYearDownloadRange(reference),
    getLastCompletedMonthlyDownloadRange(reference)
  );
}

const range = collectorRange("2026-10-20T03:00:00.000Z");
assert.deepEqual(range, { start: "2025-10-01", end: "2026-10-19" });
const chunks = splitDownloadRange(range);
assert.deepEqual(chunks, [
  { start: "2025-10-01", end: "2026-09-30" },
  { start: "2026-10-01", end: "2026-10-19" },
]);

assert.deepEqual(splitDownloadRange({ start: "2025-10-20", end: "2026-10-19" }), [
  { start: "2025-10-20", end: "2026-10-19" },
]);
assert.deepEqual(splitDownloadRange({ start: "2025-10-19", end: "2026-10-19" }), [
  { start: "2025-10-19", end: "2026-10-18" },
  { start: "2026-10-19", end: "2026-10-19" },
]);

for (const [referenceDate, expectedChunks] of [
  ["2026-10-01T03:00:00.000Z", 1],
  ["2026-10-31T03:00:00.000Z", 2],
  ["2028-03-31T03:00:00.000Z", 2],
] as const) {
  const longRange = collectorRange(referenceDate);
  const longChunks = splitDownloadRange(longRange);
  assert.equal(longChunks.length, expectedChunks, referenceDate);
  assert.ok(
    longChunks.every((chunk) => rangeDays(chunk).length <= NPM_BULK_DOWNLOAD_MAX_DAYS),
    referenceDate
  );
  assert.deepEqual(longChunks.flatMap(rangeDays), rangeDays(longRange), referenceDate);
}
assert.equal(rangeDays(collectorRange("2028-03-31T03:00:00.000Z")).length, 396);

assert.deepEqual(planDownloadRequests(["@reduxjs/toolkit", "jotai", "mobx", "@emotion/react"]), {
  bulkBatches: [["jotai", "mobx"]],
  singleNames: ["@reduxjs/toolkit", "@emotion/react"],
});
assert.deepEqual(planDownloadRequests(["p-queue"]), {
  bulkBatches: [],
  singleNames: ["p-queue"],
});
assert.deepEqual(planDownloadRequests(["@joint/core", "p-queue"]), {
  bulkBatches: [],
  singleNames: ["@joint/core", "p-queue"],
});

const unscoped = Array.from({ length: 175 }, (_, index) => `pkg-${index}`);
const scoped = Array.from({ length: 63 }, (_, index) => `@scope/pkg-${index}`);
const fullPlan = planDownloadRequests([...scoped.slice(0, 30), ...unscoped, ...scoped.slice(30)]);
assert.deepEqual(
  fullPlan.bulkBatches.map((batch) => batch.length),
  [88, 87]
);
assert.deepEqual(fullPlan.bulkBatches.flat(), unscoped);
assert.deepEqual(fullPlan.singleNames, scoped);

const oneOverLimit = planDownloadRequests(
  Array.from({ length: NPM_BULK_DOWNLOAD_MAX_PACKAGES + 1 }, (_, index) => `pkg-${index}`)
);
assert.deepEqual(
  oneOverLimit.bulkBatches.map((batch) => batch.length),
  [65, 64]
);
assert.deepEqual(oneOverLimit.singleNames, []);

const [firstChunk, secondChunk] = chunks;
const liveShaped = parseNpmBulkDownloadRange({
  ajv: {
    downloads: [{ downloads: 40802642, day: "2026-10-10" }],
    package: "ajv",
    start: "2026-10-10",
    end: "2026-10-10",
  },
  "devpick-nonexistent-pkg-zz9": null,
});
assert.deepEqual(liveShaped, {
  ajv: [{ day: "2026-10-10", downloads: 40802642 }],
  "devpick-nonexistent-pkg-zz9": null,
});
assert.throws(
  () => parseNpmBulkDownloadRange({ error: "package not found" }),
  /npm bulk download range schema invalid/
);
assert.throws(
  () => parseNpmBulkDownloadRange({ ajv: { downloads: [{ day: "2026-10-10", downloads: -1 }] } }),
  /npm bulk download range schema invalid/
);

const merged = mergeBulkDownloads(
  ["ajv", "express", "zod", "lodash", "constructor"],
  [
    {
      ajv: rangeDays(firstChunk),
      express: rangeDays(firstChunk),
      zod: null,
      lodash: rangeDays(firstChunk),
    },
    {
      ajv: rangeDays(secondChunk),
      zod: rangeDays(secondChunk),
      lodash: rangeDays(secondChunk).slice(1),
    },
  ]
);
assert.equal(merged.size, 5);

const ajv = merged.get("ajv");
assert.ok(Array.isArray(ajv));
assert.equal(assessDownloadCoverage(ajv, range).complete, true);
assert.equal(
  assessDownloadCoverage(
    sliceDownloadRange(ajv, getLastYearDownloadRange(new Date("2026-10-20"))),
    {
      start: "2025-10-20",
      end: "2026-10-19",
    }
  ).complete,
  true
);

for (const name of ["express", "zod", "constructor"]) {
  const result = merged.get(name);
  assert.ok(result instanceof Error, name);
  assert.match(result.message, new RegExp(`npm bulk downloads missing for ${name}`));
}

const lodash = merged.get("lodash");
assert.ok(Array.isArray(lodash));
assert.equal(assessDownloadCoverage(lodash, range).complete, false);

const collector = readFileSync("scripts/collect-npm-data.ts", "utf8");
assert.equal(collector.match(/https:\/\/api\.npmjs\.org\//g)?.length, 2);
assert.equal(
  collector.match(/NPM_DOWNLOAD_ATTEMPTS, \d+_000, beforeDownloadRequest\)/g)?.length,
  2
);
assert.match(collector, /takeBulkDownloads\(pkg\.name, bulkResult, downloadRange\)/);
assert.match(collector, /requireCompleteDownloads\(name, result, range\)/);
