import assert from "node:assert/strict";
import {
  CATEGORY_MAX_AGE_MS,
  isCategoryContentStale,
  isComparisonContentStale,
  isPackageContentStale,
} from "../lib/ai-staleness";

assert.equal(
  isPackageContentStale({
    hasContent: true,
    sameModel: true,
    sameVersion: true,
    storedFingerprint: "a",
    expectedFingerprint: "a",
    force: false,
  }),
  false
);
assert.equal(
  isPackageContentStale({
    hasContent: true,
    sameModel: true,
    sameVersion: true,
    storedFingerprint: "a",
    expectedFingerprint: "b",
    force: false,
  }),
  true
);
assert.equal(
  isPackageContentStale({
    hasContent: true,
    sameModel: true,
    sameVersion: true,
    storedFingerprint: "a",
    expectedFingerprint: null,
    force: false,
  }),
  true
);

assert.equal(
  isComparisonContentStale({
    hasContent: true,
    sameModel: true,
    versionsMatch: true,
    storedFingerprint: "a",
    expectedFingerprint: "b",
    force: false,
  }),
  true
);

assert.equal(
  isCategoryContentStale({
    hasContent: true,
    sameModel: true,
    storedFingerprint: "a",
    expectedFingerprint: "a",
    generatedAt: new Date("2026-07-10T00:00:00Z"),
    now: new Date("2026-08-08T00:00:00Z"),
    force: false,
  }),
  false
);
assert.equal(
  isCategoryContentStale({
    hasContent: true,
    sameModel: true,
    storedFingerprint: "a",
    expectedFingerprint: "a",
    generatedAt: new Date("2026-07-08T00:00:00Z"),
    now: new Date("2026-08-08T00:00:00Z"),
    force: false,
  }),
  true
);
assert.equal(CATEGORY_MAX_AGE_MS, 30 * 24 * 60 * 60 * 1000);
