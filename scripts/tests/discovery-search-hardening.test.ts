import assert from "node:assert/strict";
import {
  DISCOVERY_DETAILS_BATCH_SIZE,
  DISCOVERY_DETAILS_DELAY_MS,
  DISCOVERY_SEARCH_BATCH_SIZE,
  DISCOVERY_SEARCH_DELAY_MS,
  createDiscoveryDownloadStats,
  createDiscoverySearchStats,
  formatDiscoveryDownloadSummary,
  formatDiscoverySearchSummary,
  getRetryDelayMs,
  recordDiscoveryDownloadOutcome,
  recordDiscoverySearchOutcome,
  shouldWarnAboutDiscoveryGithubStars,
  shouldWarnAboutDiscoveryDownloads,
  shouldWarnAboutDiscoverySearch,
} from "../lib/discovery-search";

assert.equal(DISCOVERY_DETAILS_BATCH_SIZE, 1);
assert.equal(DISCOVERY_DETAILS_DELAY_MS, 2500);
assert.equal(DISCOVERY_SEARCH_BATCH_SIZE, 1);
assert.equal(DISCOVERY_SEARCH_DELAY_MS, 2500);

const retryAfterResponse = new Response(null, {
  status: 429,
  headers: { "Retry-After": "3" },
});

assert.equal(getRetryDelayMs(retryAfterResponse, 0), 3000);
assert.equal(getRetryDelayMs(new Response(null, { status: 429 }), 2), 4000);

const stats = createDiscoverySearchStats(4);
recordDiscoverySearchOutcome(stats, { ok: true, resultCount: 12 });
recordDiscoverySearchOutcome(stats, { ok: true, resultCount: 0 });
recordDiscoverySearchOutcome(stats, { ok: false, status: 429, resultCount: 0 });
recordDiscoverySearchOutcome(stats, { ok: false, status: 500, resultCount: 0 });

assert.deepEqual(stats, {
  total: 4,
  succeeded: 2,
  empty: 1,
  http429: 1,
  httpErrors: 2,
  networkErrors: 0,
});
assert.equal(shouldWarnAboutDiscoverySearch(stats), true);

const summary = formatDiscoverySearchSummary(stats);

assert.match(summary, /\| npm search queries \| 4 \|/);
assert.match(summary, /\| npm search HTTP 429 \| 1 \|/);
assert.match(summary, /\| npm search empty results \| 1 \|/);

const downloadStats = createDiscoveryDownloadStats();
recordDiscoveryDownloadOutcome(downloadStats, { ok: true });
recordDiscoveryDownloadOutcome(downloadStats, { ok: false, status: 429 });
recordDiscoveryDownloadOutcome(downloadStats, { ok: false, status: 503 });
recordDiscoveryDownloadOutcome(downloadStats, { ok: false });

assert.deepEqual(downloadStats, {
  total: 4,
  succeeded: 1,
  http429: 1,
  httpErrors: 2,
  networkErrors: 1,
});
assert.equal(shouldWarnAboutDiscoveryDownloads(downloadStats), true);

const downloadSummary = formatDiscoveryDownloadSummary(downloadStats);

assert.match(downloadSummary, /\| npm downloads queries \| 4 \|/);
assert.match(downloadSummary, /\| npm downloads HTTP 429 \| 1 \|/);
assert.match(downloadSummary, /\| npm downloads network errors \| 1 \|/);

assert.equal(shouldWarnAboutDiscoveryGithubStars(404), false);
assert.equal(shouldWarnAboutDiscoveryGithubStars(403), true);
assert.equal(shouldWarnAboutDiscoveryGithubStars(500), true);
