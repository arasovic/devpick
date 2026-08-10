import assert from "node:assert/strict";
import {
  CATEGORY_MAX_AGE_MS,
  buildFactsBasedCategoryFingerprint,
  buildFactsBasedComparisonFingerprint,
  buildFactsBasedPackageFingerprint,
  isCategoryContentStale,
  isCategoryContentStaleByFacts,
  isComparisonContentStale,
  isComparisonContentStaleByFacts,
  isLegacyCategoryContentStale,
  isLegacyComparisonContentStale,
  isLegacyPackageContentStale,
  isPackageContentStale,
  isPackageContentStaleByFacts,
} from "../lib/ai-staleness";
import { isPackageFactsCurrent } from "../lib/package-facts";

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

assert.equal(
  isLegacyPackageContentStale({
    hasContent: true,
    sameModel: true,
    sameVersion: true,
    storedFingerprint: null,
    expectedFingerprint: "new-fingerprint",
    force: false,
  }),
  false
);
assert.equal(
  isLegacyComparisonContentStale({
    hasContent: true,
    sameModel: true,
    versionsMatch: true,
    storedFingerprint: null,
    expectedFingerprint: "new-fingerprint",
    force: false,
  }),
  false
);
assert.equal(
  isLegacyCategoryContentStale({
    hasContent: true,
    sameModel: true,
    storedFingerprint: null,
    expectedFingerprint: "new-fingerprint",
    generatedAt: new Date("2026-06-01T00:00:00Z"),
    now: new Date("2026-08-10T00:00:00Z"),
    force: false,
  }),
  false
);
assert.equal(
  isLegacyPackageContentStale({
    hasContent: true,
    sameModel: true,
    sameVersion: true,
    storedFingerprint: "old-fingerprint",
    expectedFingerprint: "new-fingerprint",
    force: false,
  }),
  true
);

const currentFactFields = {
  packageVersion: "1.0.0",
  groundingFingerprint: "grounding-fingerprint",
  sourceHash: "source-hash",
  spanAlgorithmVersion: "v1",
  factSchemaVersion: "v1",
  extractionModel: "google/gemini-2.5-flash-lite",
  extractionPromptVersion: "v1",
  verificationModel: "google/gemini-2.5-flash-lite",
  verificationPromptVersion: "v1",
};
assert.equal(
  isPackageFactsCurrent({ stored: currentFactFields, expected: { ...currentFactFields } }),
  true
);
assert.equal(
  isPackageFactsCurrent({
    stored: currentFactFields,
    expected: { ...currentFactFields, sourceHash: "changed" },
  }),
  false
);
assert.equal(
  isPackageFactsCurrent({
    stored: currentFactFields,
    expected: { ...currentFactFields, verificationModel: "openai/gpt-5.6-luna" },
  }),
  false
);

const factsPackageFingerprint = buildFactsBasedPackageFingerprint(
  "fact-fingerprint-a",
  "editorial"
);
assert.equal(
  factsPackageFingerprint,
  buildFactsBasedPackageFingerprint("fact-fingerprint-a", "editorial")
);
assert.notEqual(
  factsPackageFingerprint,
  buildFactsBasedPackageFingerprint("fact-fingerprint-b", "editorial")
);

assert.equal(
  buildFactsBasedComparisonFingerprint(["fact-a", "fact-b"], "ctx"),
  buildFactsBasedComparisonFingerprint(["fact-a", "fact-b"], "ctx")
);
assert.notEqual(
  buildFactsBasedComparisonFingerprint(["fact-a", "fact-b"], "ctx"),
  buildFactsBasedComparisonFingerprint(["fact-a", "fact-c"], "ctx")
);

assert.equal(
  buildFactsBasedCategoryFingerprint(
    [
      { packageId: 2, factFingerprint: "b" },
      { packageId: 1, factFingerprint: "a" },
    ],
    "ctx"
  ),
  buildFactsBasedCategoryFingerprint(
    [
      { packageId: 1, factFingerprint: "a" },
      { packageId: 2, factFingerprint: "b" },
    ],
    "ctx"
  )
);
assert.notEqual(
  buildFactsBasedCategoryFingerprint([{ packageId: 1, factFingerprint: "a" }], "ctx"),
  buildFactsBasedCategoryFingerprint([{ packageId: 1, factFingerprint: "b" }], "ctx")
);

const factsFingerprintA = "fact-fingerprint-a";
const factsFingerprintB = "fact-fingerprint-b";

// Fingerprint matrix: a changed package-fact fingerprint makes content stale.
assert.equal(
  isPackageContentStaleByFacts({
    hasContent: true,
    sameModel: true,
    sameVersion: true,
    storedFingerprint: buildFactsBasedPackageFingerprint(factsFingerprintA, ""),
    factFingerprint: factsFingerprintA,
    editorialHash: "",
    force: false,
  }),
  false
);
assert.equal(
  isPackageContentStaleByFacts({
    hasContent: true,
    sameModel: true,
    sameVersion: true,
    storedFingerprint: buildFactsBasedPackageFingerprint(factsFingerprintA, ""),
    factFingerprint: factsFingerprintB,
    editorialHash: "",
    force: false,
  }),
  true
);
assert.equal(
  isPackageContentStaleByFacts({
    hasContent: true,
    sameModel: true,
    sameVersion: true,
    storedFingerprint: "x",
    factFingerprint: null,
    editorialHash: "",
    force: false,
  }),
  true
);

// Comparison ordered-pair matrix: same pair in the same order is stable;
// a changed fact fingerprint makes the comparison stale.
assert.equal(
  isComparisonContentStaleByFacts({
    hasContent: true,
    sameModel: true,
    versionsMatch: true,
    storedFingerprint: buildFactsBasedComparisonFingerprint(
      [factsFingerprintA, factsFingerprintB],
      "ctx"
    ),
    factFingerprints: [factsFingerprintA, factsFingerprintB],
    context: "ctx",
    force: false,
  }),
  false
);
assert.equal(
  isComparisonContentStaleByFacts({
    hasContent: true,
    sameModel: true,
    versionsMatch: true,
    storedFingerprint: buildFactsBasedComparisonFingerprint(
      [factsFingerprintA, factsFingerprintB],
      "ctx"
    ),
    factFingerprints: [factsFingerprintB, factsFingerprintA],
    context: "ctx",
    force: false,
  }),
  true
);

// Category membership matrix: adding or removing a member changes the
// fingerprint and makes the category stale; the 30-day rule still applies.
const twoMembers = [
  { packageId: 1, factFingerprint: factsFingerprintA },
  { packageId: 2, factFingerprint: factsFingerprintB },
];
assert.equal(
  isCategoryContentStaleByFacts({
    hasContent: true,
    sameModel: true,
    storedFingerprint: buildFactsBasedCategoryFingerprint(twoMembers, ""),
    members: twoMembers,
    context: "",
    generatedAt: new Date("2026-07-15T00:00:00Z"),
    now: new Date("2026-08-09T00:00:00Z"),
    force: false,
  }),
  false
);
assert.equal(
  isCategoryContentStaleByFacts({
    hasContent: true,
    sameModel: true,
    storedFingerprint: buildFactsBasedCategoryFingerprint(twoMembers, ""),
    members: [twoMembers[0]!],
    context: "",
    generatedAt: new Date("2026-07-15T00:00:00Z"),
    now: new Date("2026-08-09T00:00:00Z"),
    force: false,
  }),
  true
);
assert.equal(
  isCategoryContentStaleByFacts({
    hasContent: true,
    sameModel: true,
    storedFingerprint: buildFactsBasedCategoryFingerprint(twoMembers, ""),
    members: twoMembers,
    context: "",
    generatedAt: new Date("2026-07-09T00:00:00Z"),
    now: new Date("2026-08-09T00:00:00Z"),
    force: false,
  }),
  true
);
