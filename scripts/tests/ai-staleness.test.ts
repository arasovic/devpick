import assert from "node:assert/strict";
import { isCategoryContentStale } from "../lib/ai/ai-staleness";

const now = Date.UTC(2026, 11, 17);
const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

assert.equal(isCategoryContentStale(null, now), true);
assert.equal(isCategoryContentStale(new Date(now - thirtyDaysMs), now), true);
assert.equal(isCategoryContentStale(new Date(now - thirtyDaysMs + 1), now), false);
assert.equal(isCategoryContentStale(new Date(now - 60 * 60 * 1000), now), false);
