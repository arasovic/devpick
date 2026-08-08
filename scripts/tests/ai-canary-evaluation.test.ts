import assert from "node:assert/strict";
import { evaluateGenerationCheckpoint } from "../lib/ai-canary-evaluation";
import type { GroundingSource } from "../lib/package-grounding";
import type { GroundedPackageData } from "../lib/prompts";

const repeatedWords = (count: number) =>
  Array.from({ length: count }, (_, index) => `word${index}`).join(" ");

const rslintSource: GroundingSource = {
  packageName: "@rslint/core",
  kind: "npm_readme",
  text: [
    "Rslint is a **Go-based** linter.",
    "Powered by typescript-go for typed linting.",
    "Typed linting first.",
    "This sentence separates the two supported excerpts.",
    "Project-level analysis is supported.",
  ].join("\n"),
  hash: "rslint-source",
};
const ultraciteSource: GroundingSource = {
  packageName: "ultracite",
  kind: "npm_readme",
  text: "Ultracite provides Rust-based tooling integrations.",
  hash: "ultracite-source",
};

const packageA: GroundedPackageData = {
  name: "@rslint/core",
  stars: 100,
  grounding: [rslintSource],
};
const packageB: GroundedPackageData = {
  name: "ultracite",
  stars: 200,
  grounding: [ultraciteSource],
};
const sources = [rslintSource, ultraciteSource];

const criteria = Object.fromEntries(
  Array.from({ length: 12 }, (_, index) => [
    `Criterion ${index + 1}`,
    { a: "Focused Go analysis", b: "Broad preset integration", winner: "tie" },
  ])
);

function contentWithEvidence(evidence: string, packageName = "@rslint/core") {
  return {
    verdict: `@rslint/core is written in Go and powered by typescript-go. Ultracite uses Rust-based tooling. ${repeatedWords(540)}`,
    criteria,
    groundingClaims: [
      {
        packageName,
        claim: "Rslint is implemented in Go.",
        evidence,
      },
    ],
  };
}

const valid = evaluateGenerationCheckpoint({
  content: contentWithEvidence("Rslint is a Go-based linter"),
  packageA,
  packageB,
  sources,
});
assert.deepEqual(valid.gates, {
  schema: true,
  shape: true,
  identity: true,
  metrics: true,
  literalEvidence: true,
  eligibleForVerification: true,
});
assert.deepEqual(valid.violations, []);
assert.ok(valid.parsedContent);

const staleIdentity = evaluateGenerationCheckpoint({
  content: {
    ...contentWithEvidence("Rslint is a Go-based linter"),
    verdict: `@rslint/core is written in Rust. It now interoperates with Go. ${repeatedWords(550)}`,
  },
  packageA,
  packageB,
  sources,
});
assert.equal(staleIdentity.gates.identity, false);
assert.equal(staleIdentity.gates.literalEvidence, true);
assert.match(staleIdentity.violations.join("\n"), /stale Rust framing/i);

const wrongMetrics = evaluateGenerationCheckpoint({
  content: {
    ...contentWithEvidence("Rslint is a Go-based linter"),
    verdict: `@rslint/core is written in Go. @rslint/core leads in GitHub stars. ${repeatedWords(550)}`,
  },
  packageA,
  packageB,
  sources,
});
assert.equal(wrongMetrics.gates.shape, true);
assert.equal(wrongMetrics.gates.metrics, false);
assert.match(wrongMetrics.violations.join("\n"), /actually leads/i);

const invalidShape = evaluateGenerationCheckpoint({
  content: {
    ...contentWithEvidence("Rslint is a Go-based linter"),
    verdict: "@rslint/core is written in Go.",
    criteria: {},
  },
  packageA,
  packageB,
  sources,
});
assert.equal(invalidShape.gates.schema, true);
assert.equal(invalidShape.gates.shape, false);
assert.equal(invalidShape.gates.identity, true);
assert.equal(invalidShape.gates.literalEvidence, true);
assert.equal(invalidShape.gates.eligibleForVerification, false);

const noncontiguousEvidence = evaluateGenerationCheckpoint({
  content: contentWithEvidence("Typed linting first. Project-level analysis is supported."),
  packageA,
  packageB,
  sources,
});
assert.equal(noncontiguousEvidence.gates.literalEvidence, false);
assert.match(noncontiguousEvidence.violations.join("\n"), /evidence not found/i);

const translatedEvidence = evaluateGenerationCheckpoint({
  content: contentWithEvidence("Rslint Go dilinde yazılmış bir linterdır"),
  packageA,
  packageB,
  sources,
});
assert.equal(translatedEvidence.gates.literalEvidence, false);

const unknownPackage = evaluateGenerationCheckpoint({
  content: contentWithEvidence("Rslint is a Go-based linter", "unknown-package"),
  packageA,
  packageB,
  sources,
});
assert.equal(unknownPackage.gates.literalEvidence, false);
assert.match(unknownPackage.violations.join("\n"), /unknown package/i);

const invalidSchemaWithUsefulFields = evaluateGenerationCheckpoint({
  content: {
    ...contentWithEvidence("Rslint is a Go-based linter"),
    unexpected: true,
    groundingClaims: "not-an-array",
  },
  packageA,
  packageB,
  sources,
});
assert.equal(invalidSchemaWithUsefulFields.gates.schema, false);
assert.equal(invalidSchemaWithUsefulFields.gates.shape, true);
assert.equal(invalidSchemaWithUsefulFields.gates.identity, true);
assert.equal(invalidSchemaWithUsefulFields.gates.metrics, true);
assert.equal(invalidSchemaWithUsefulFields.gates.literalEvidence, false);
assert.equal(invalidSchemaWithUsefulFields.gates.eligibleForVerification, false);
assert.match(invalidSchemaWithUsefulFields.violations.join("\n"), /grounding claims are invalid/i);

process.stdout.write("AI canary evaluation tests passed\n");
