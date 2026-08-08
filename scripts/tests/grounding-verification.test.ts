import assert from "node:assert/strict";
import {
  buildGroundingVerificationPrompt,
  validateGroundingEvidence,
} from "../lib/grounding-verification";
import type { GroundingSource } from "../lib/package-grounding";

const claim = {
  packageName: "@rslint/core",
  claim: "Rslint uses typescript-go for typed linting.",
  evidence: "Powered by typescript-go",
};
const sources: GroundingSource[] = [
  {
    packageName: "@rslint/core",
    kind: "npm_readme",
    text: "RSLint is a Go-based linter.\nPowered by   typescript-go for typed linting.",
    hash: "source-hash",
  },
];

assert.deepEqual(
  validateGroundingEvidence({ supported: true, claims: [claim], violations: [] }, sources),
  { valid: true, violations: [] }
);

const alternateEvidence = {
  ...claim,
  evidence: "RSLint is a Go-based linter.",
};
assert.deepEqual(
  validateGroundingEvidence(
    { supported: true, claims: [alternateEvidence], violations: [] },
    sources,
    [claim]
  ),
  { valid: true, violations: [] }
);

const markdownSource: GroundingSource[] = [
  {
    packageName: "tool",
    kind: "npm_readme",
    text: "- ⚡ **Typed linting first**: Enables typed linting by default for advanced analysis",
    hash: "markdown-source-hash",
  },
];
const markdownClaim = {
  packageName: "tool",
  claim: "Typed linting is enabled by default.",
  evidence: "Typed linting first: Enables typed linting by default for advanced analysis",
};
assert.deepEqual(
  validateGroundingEvidence(
    {
      supported: true,
      claims: [{ ...markdownClaim, evidence: `${markdownClaim.evidence}.` }],
      violations: [],
    },
    markdownSource,
    [markdownClaim]
  ),
  { valid: true, violations: [] }
);

const rustClaim = {
  packageName: "@rslint/core",
  claim: "RSLint is written in Rust.",
  evidence: "written in Rust",
};
const rustResult = validateGroundingEvidence(
  { supported: true, claims: [rustClaim], violations: [] },
  sources
);
assert.equal(rustResult.valid, false);
assert.match(rustResult.violations.join("\n"), /not found/i);

const unknownPackageResult = validateGroundingEvidence(
  {
    supported: true,
    claims: [{ ...claim, packageName: "unknown" }],
    violations: [],
  },
  sources
);
assert.equal(unknownPackageResult.valid, false);
assert.match(unknownPackageResult.violations.join("\n"), /unknown package/i);

assert.deepEqual(
  validateGroundingEvidence(
    { supported: false, claims: [], violations: ["Verifier rejected architecture claim"] },
    sources
  ),
  {
    valid: false,
    violations: [
      "Verifier rejected architecture claim",
      "Grounding verification returned no claims",
    ],
  }
);

const prompt = buildGroundingVerificationPrompt(
  { summary: "Rslint uses typescript-go." },
  [claim],
  sources
);
assert.match(prompt.system, /independent source verifier/i);
assert.match(prompt.user, /AUTHORITATIVE PACKAGE DOCUMENTATION/);
assert.match(prompt.user, /Powered by   typescript-go/);
assert.match(prompt.user, /Rslint uses typescript-go/);

const manyClaims = Array.from({ length: 18 }, (_, index) => ({
  packageName: "@rslint/core",
  claim: `Rslint claim ${index + 1}.`,
  evidence: "Powered by typescript-go",
}));
const largeVerificationPrompt = buildGroundingVerificationPrompt(
  { summary: "Rslint uses typescript-go." },
  manyClaims,
  sources
);
assert.ok(largeVerificationPrompt.maxTokens >= 3_000);
assert.ok(largeVerificationPrompt.maxTokens <= 4_000);
