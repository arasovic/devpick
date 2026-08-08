import assert from "node:assert/strict";
import { computeContentDiff, contentHash } from "../report-ai-content-counts";

assert.equal(
  contentHash({ verdictText: "a", comparisonData: {} }),
  contentHash({ verdictText: "a", comparisonData: {} })
);
assert.notEqual(
  contentHash({ verdictText: "a", comparisonData: {} }),
  contentHash({ verdictText: "b", comparisonData: {} })
);

const before = {
  packages: 2,
  comparisons: [
    { id: 1, hash: contentHash({ verdictText: "old", comparisonData: {} }) },
    { id: 2, hash: contentHash({ verdictText: "same", comparisonData: {} }) },
  ],
  categories: [{ id: 5, hash: contentHash({ description: "old" }) }],
  aiContent: [
    { id: 9, hash: contentHash({ summary: "old", whenToUse: "u", whenNotToUse: "n" }) },
    { id: 10, hash: contentHash({ summary: "same", whenToUse: "u", whenNotToUse: "n" }) },
  ],
};
const after = {
  packages: 3,
  comparisons: [
    { id: 1, hash: contentHash({ verdictText: "new", comparisonData: {} }) },
    { id: 2, hash: contentHash({ verdictText: "same", comparisonData: {} }) },
    { id: 3, hash: contentHash({ verdictText: "added", comparisonData: {} }) },
  ],
  categories: [],
  aiContent: [
    { id: 10, hash: contentHash({ summary: "same", whenToUse: "u", whenNotToUse: "n" }) },
    { id: 11, hash: contentHash({ summary: "added", whenToUse: "u", whenNotToUse: "n" }) },
  ],
};
const diff = computeContentDiff(before, after);
assert.deepEqual(diff.comparisons, { added: 1, changed: 1, unchanged: 1, removed: 0 });
assert.deepEqual(diff.categories, { added: 0, changed: 0, unchanged: 0, removed: 1 });
assert.deepEqual(diff.aiContent, { added: 1, changed: 0, unchanged: 1, removed: 1 });
assert.deepEqual(diff.packages, { added: 0, changed: 0, unchanged: 0, removed: 0 });
