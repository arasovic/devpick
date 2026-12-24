import assert from "node:assert/strict";
import {
  DISCOVERY_DETAILS_DELAY_MS,
  DISCOVERY_SEARCH_DELAY_MS,
  createDiscoveryRequestStats,
  createDiscoverySearchStats,
  formatDiscoveryRequestSummary,
  formatDiscoverySearchSummary,
  parseDiscoveryPackageResponses,
  parseDiscoverySettledResponse,
  recordDiscoveryRequestOutcome,
  recordDiscoverySearchOutcome,
  shouldWarnAboutDiscoveryGithubStars,
  shouldWarnAboutDiscoveryRequests,
  shouldWarnAboutDiscoverySearch,
} from "../lib/discovery/discovery-search";
import { MAX_RETRY_DELAY_MS, fetchWithRetry, getRetryDelayMs, githubHeaders } from "../lib/api";

assert.equal(DISCOVERY_DETAILS_DELAY_MS, 2500);
assert.equal(DISCOVERY_SEARCH_DELAY_MS, 2500);

const retryAfterResponse = new Response(null, {
  status: 429,
  headers: { "Retry-After": "3" },
});

assert.equal(getRetryDelayMs(retryAfterResponse, 0), 3000);
assert.equal(getRetryDelayMs(new Response(null, { status: 429 }), 2), 4000);
assert.equal(
  getRetryDelayMs(new Response(null, { status: 503, headers: { "Retry-After": "3456" } }), 0),
  MAX_RETRY_DELAY_MS
);

const originalFetch = globalThis.fetch;
let fetchCalls = 0;
globalThis.fetch = async () => {
  fetchCalls++;
  return new Response(null, { status: 503, headers: { "Retry-After": "3456" } });
};
const finalAttemptStartedAt = Date.now();
const finalAttemptResponse = await fetchWithRetry("https://example.test/size", {}, 1);
globalThis.fetch = originalFetch;
assert.equal(finalAttemptResponse.status, 503);
assert.equal(fetchCalls, 1);
assert.ok(Date.now() - finalAttemptStartedAt < 1000);

const stats = createDiscoverySearchStats(4);
recordDiscoverySearchOutcome(stats, { ok: true, resultCount: 12 });
recordDiscoverySearchOutcome(stats, { ok: true, resultCount: 0 });
recordDiscoverySearchOutcome(stats, {
  ok: false,
  kind: "http",
  status: 429,
  resultCount: 0,
});
recordDiscoverySearchOutcome(stats, {
  ok: false,
  kind: "http",
  status: 500,
  resultCount: 0,
});

assert.deepEqual(stats, {
  total: 4,
  succeeded: 2,
  empty: 1,
  http429: 1,
  httpErrors: 2,
  networkErrors: 0,
  schemaErrors: 0,
});
assert.equal(shouldWarnAboutDiscoverySearch(stats), true);

const summary = formatDiscoverySearchSummary(stats);

assert.match(summary, /\| npm search queries \| 4 \|/);
assert.match(summary, /\| npm search HTTP 429 \| 1 \|/);
assert.match(summary, /\| npm search empty results \| 1 \|/);

const requestStats = createDiscoveryRequestStats();
recordDiscoveryRequestOutcome(requestStats, { ok: true });
recordDiscoveryRequestOutcome(requestStats, { ok: false, kind: "http", status: 429 });
recordDiscoveryRequestOutcome(requestStats, { ok: false, kind: "http", status: 503 });
recordDiscoveryRequestOutcome(requestStats, { ok: false, kind: "network" });
recordDiscoveryRequestOutcome(requestStats, { ok: false, kind: "schema" });

assert.deepEqual(requestStats, {
  total: 5,
  succeeded: 1,
  http429: 1,
  httpErrors: 2,
  networkErrors: 1,
  schemaErrors: 1,
});
assert.equal(shouldWarnAboutDiscoveryRequests(requestStats), true);

const requestSummary = formatDiscoveryRequestSummary("npm downloads", requestStats);

assert.match(requestSummary, /\| npm downloads queries \| 5 \|/);
assert.match(requestSummary, /\| npm downloads HTTP 429 \| 1 \|/);
assert.match(requestSummary, /\| npm downloads network errors \| 1 \|/);
assert.match(requestSummary, /\| npm downloads schema errors \| 1 \|/);

const validResponse = await parseDiscoverySettledResponse(
  {
    status: "fulfilled",
    value: new Response(JSON.stringify({ downloads: 123 }), { status: 200 }),
  },
  (value) => value as { downloads: number }
);
assert.deepEqual(validResponse, {
  data: { downloads: 123 },
  outcome: { ok: true },
  error: null,
});

const schemaResponse = await parseDiscoverySettledResponse(
  {
    status: "fulfilled",
    value: new Response(JSON.stringify({ downloads: "invalid" }), { status: 200 }),
  },
  () => {
    throw new Error("schema invalid");
  }
);
assert.deepEqual(schemaResponse, {
  data: null,
  outcome: { ok: false, kind: "schema" },
  error: "schema invalid",
});

const networkResponse = await parseDiscoverySettledResponse(
  { status: "rejected", reason: new Error("connection reset") },
  (value) => value
);
assert.deepEqual(networkResponse, {
  data: null,
  outcome: { ok: false, kind: "network" },
  error: "connection reset",
});

const bodyNetworkResponse = await parseDiscoverySettledResponse(
  {
    status: "fulfilled",
    value: new Response(
      new ReadableStream({
        start(controller) {
          controller.error(new Error("body connection reset"));
        },
      }),
      { status: 200 }
    ),
  },
  (value) => value
);
assert.deepEqual(bodyNetworkResponse, {
  data: null,
  outcome: { ok: false, kind: "network" },
  error: "body connection reset",
});

const independentPackageResponses = await parseDiscoveryPackageResponses(
  {
    status: "fulfilled",
    value: new Response(JSON.stringify({ repository: [] }), { status: 200 }),
  },
  {
    status: "fulfilled",
    value: new Response(JSON.stringify({ downloads: 123 }), { status: 200 }),
  },
  () => {
    throw new Error("registry schema invalid");
  },
  (value) => value as { downloads: number }
);
assert.deepEqual(independentPackageResponses.registry.outcome, {
  ok: false,
  kind: "schema",
});
assert.deepEqual(independentPackageResponses.downloads, {
  data: { downloads: 123 },
  outcome: { ok: true },
  error: null,
});

assert.equal(shouldWarnAboutDiscoveryGithubStars(404), false);
assert.equal(shouldWarnAboutDiscoveryGithubStars(403), true);
assert.equal(shouldWarnAboutDiscoveryGithubStars(500), true);

assert.equal(githubHeaders("test-token").Authorization, "Bearer test-token");
assert.equal("Authorization" in githubHeaders(undefined), false);
