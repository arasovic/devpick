import assert from "node:assert/strict";
import { getTableColumns } from "drizzle-orm";
import {
  buildCategoryFingerprint,
  buildComparisonFingerprint,
  buildPackageFingerprint,
  hashGroundingText,
  normalizeEvidenceText,
} from "../lib/package-grounding";
import { categories, comparisons, packageAiContent, packageGrounding } from "../../src/lib/schema";

assert.equal(normalizeEvidenceText("  TypeScript\n  Go  "), "typescript go");
assert.equal(hashGroundingText("same"), hashGroundingText("same"));
assert.notEqual(hashGroundingText("same"), hashGroundingText("changed"));

const packageFingerprint = buildPackageFingerprint("source-hash", "editorial-hash");
assert.equal(packageFingerprint, buildPackageFingerprint("source-hash", "editorial-hash"));
assert.notEqual(packageFingerprint, buildPackageFingerprint("new-source", "editorial-hash"));

assert.equal(
  buildComparisonFingerprint(["beta", "alpha"], "context"),
  buildComparisonFingerprint(["alpha", "beta"], "context")
);
assert.equal(
  buildCategoryFingerprint(
    [
      { packageId: 2, fingerprint: "b" },
      { packageId: 1, fingerprint: "a" },
    ],
    "ctx"
  ),
  buildCategoryFingerprint(
    [
      { packageId: 1, fingerprint: "a" },
      { packageId: 2, fingerprint: "b" },
    ],
    "ctx"
  )
);

assert.ok(getTableColumns(packageGrounding).sourceHash);
assert.ok(getTableColumns(packageAiContent).groundingFingerprint);
assert.ok(getTableColumns(packageAiContent).groundedFacts);
assert.ok(getTableColumns(comparisons).groundingFingerprint);
assert.ok(getTableColumns(categories).groundingFingerprint);
