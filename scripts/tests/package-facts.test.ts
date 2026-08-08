import assert from "node:assert/strict";
import { getTableColumns } from "drizzle-orm";
import {
  buildFactId,
  buildPackageFactsFingerprint,
  factCandidateSchema,
  FACT_EXTRACTION_PROMPT_VERSION,
  FACT_SCHEMA_VERSION,
  FACT_VERIFICATION_PROMPT_VERSION,
  isPackageFactsCurrent,
  verifiedPackageFactSchema,
} from "../lib/package-facts";
import { packageFacts } from "../../src/lib/schema";

assert.equal(FACT_SCHEMA_VERSION, "v1");
assert.equal(FACT_EXTRACTION_PROMPT_VERSION, "v1");
assert.equal(FACT_VERIFICATION_PROMPT_VERSION, "v1");

const candidate = {
  packageName: "tool",
  claim: "Tool is written in Go.",
  spanIds: ["span-0001-abcdefabcdef"],
};

assert.deepEqual(factCandidateSchema.parse(candidate), candidate);
assert.throws(() => factCandidateSchema.parse({ ...candidate, spanIds: [] }));
assert.throws(() => factCandidateSchema.parse({ ...candidate, spanIds: ["span-1-xyz"] }));
assert.throws(() =>
  factCandidateSchema.parse({
    ...candidate,
    spanIds: [
      "span-0001-abcdefabcdef",
      "span-0002-abcdefabcdef",
      "span-0003-abcdefabcdef",
      "span-0004-abcdefabcdef",
      "span-0005-abcdefabcdef",
    ],
  })
);
assert.throws(() => factCandidateSchema.parse({ ...candidate, claim: "" }));
assert.throws(() => factCandidateSchema.parse({ ...candidate, extra: true }));

const verified = verifiedPackageFactSchema.parse({ id: "fact-abcdef0123456789", ...candidate });
assert.equal(verified.id, "fact-abcdef0123456789");
assert.throws(() => verifiedPackageFactSchema.parse({ id: "other", ...candidate }));
assert.throws(() =>
  verifiedPackageFactSchema.parse({ id: "fact-abcdef0123456789", ...candidate, extra: true })
);

const claim = "Tool exposes createTool().";
const orderedId = buildFactId(claim, ["span-0002-bbbbbbbbbbbb", "span-0001-aaaaaaaaaaaa"]);
const reorderedId = buildFactId(claim, ["span-0001-aaaaaaaaaaaa", "span-0002-bbbbbbbbbbbb"]);
assert.equal(orderedId, reorderedId);
assert.match(orderedId, /^fact-[a-f0-9]{16}$/u);
assert.notEqual(
  buildFactId(claim, ["span-0001-aaaaaaaaaaaa"]),
  buildFactId("Changed claim", ["span-0001-aaaaaaaaaaaa"])
);
assert.throws(() => buildFactId(claim, ["span-0001-aaaaaaaaaaaa", "span-0001-aaaaaaaaaaaa"]));

const fingerprintInput = {
  sourceHash: "source-hash",
  editorialHash: "editorial-hash",
  spanAlgorithmVersion: "v1",
  factSchemaVersion: "v1",
  extractionPromptVersion: "v1",
  extractionModel: "google/gemini-2.5-flash-lite",
  verificationPromptVersion: "v1",
  verificationModel: "google/gemini-2.5-flash-lite",
};
const fingerprint = buildPackageFactsFingerprint(fingerprintInput);
assert.match(fingerprint, /^[a-f0-9]{64}$/u);
assert.equal(fingerprint, buildPackageFactsFingerprint(fingerprintInput));
for (const key of Object.keys(fingerprintInput) as (keyof typeof fingerprintInput)[]) {
  const changed = buildPackageFactsFingerprint({ ...fingerprintInput, [key]: "changed" });
  assert.notEqual(changed, fingerprint, `fingerprint must change when ${key} changes`);
}

const stored = {
  packageVersion: "1.0.0",
  groundingFingerprint: fingerprint,
  sourceHash: "source-hash",
  spanAlgorithmVersion: "v1",
  factSchemaVersion: "v1",
  extractionModel: "google/gemini-2.5-flash-lite",
  extractionPromptVersion: "v1",
  verificationModel: "google/gemini-2.5-flash-lite",
  verificationPromptVersion: "v1",
};
assert.equal(isPackageFactsCurrent({ stored, expected: { ...stored } }), true);
for (const key of Object.keys(stored) as (keyof typeof stored)[]) {
  const changed = isPackageFactsCurrent({
    stored,
    expected: { ...stored, [key]: "changed" },
  });
  assert.equal(changed, false, `freshness must fail when ${key} changes`);
}

const columns = getTableColumns(packageFacts);
assert.ok(columns.packageId);
assert.ok(columns.packageVersion);
assert.ok(columns.groundingFingerprint);
assert.ok(columns.sourceHash);
assert.ok(columns.spanAlgorithmVersion);
assert.ok(columns.factSchemaVersion);
assert.ok(columns.extractionModel);
assert.ok(columns.extractionPromptVersion);
assert.ok(columns.verificationModel);
assert.ok(columns.verificationPromptVersion);
assert.ok(columns.facts);
assert.ok(columns.verifiedAt);
