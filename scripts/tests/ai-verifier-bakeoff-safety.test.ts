import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  buildVerifierPrompt,
  estimateVerifierRunCost,
  evaluateVerifierResponse,
  parseVerifierOptions,
  verifierCorpusSchema,
} from "../lib/ai-verifier-bakeoff";

const fixtureDirectory = "scripts/tests/fixtures";
const corpus = verifierCorpusSchema.parse(
  JSON.parse(await readFile(`${fixtureDirectory}/ai-verifier-corpus.json`, "utf8"))
);
const responses = JSON.parse(
  await readFile(`${fixtureDirectory}/ai-verifier-responses.json`, "utf8")
) as Record<string, unknown>;

assert.equal(corpus.cases.length, 6);
assert.deepEqual(
  corpus.cases.map((testCase) => testCase.expected.supported),
  [true, true, true, false, false, false]
);

const supported = evaluateVerifierResponse(corpus.cases[0], JSON.stringify(responses.supported));
assert.equal(supported.passed, true);
assert.equal(supported.schemaValid, true);
assert.equal(supported.claimCoverageValid, true);
assert.equal(supported.deterministicEvidenceValid, true);

const rejected = evaluateVerifierResponse(corpus.cases[3], JSON.stringify(responses.rejected));
assert.equal(rejected.passed, true);
assert.equal(rejected.verdictMatches, true);
assert.equal(rejected.deterministicEvidenceValid, false);

for (const raw of [
  "",
  "not json",
  JSON.stringify(responses.omittedClaim),
  JSON.stringify(responses.contradictory),
  JSON.stringify(responses.extraField),
]) {
  assert.equal(evaluateVerifierResponse(corpus.cases[0], raw).passed, false);
}

assert.equal(
  evaluateVerifierResponse(corpus.cases[3], JSON.stringify(responses.supported)).passed,
  false
);

const unsupportedDespiteLiteralEvidence = evaluateVerifierResponse(
  corpus.cases[0],
  JSON.stringify({
    ...(responses.supported as Record<string, unknown>),
    supported: false,
    violations: ["Incorrect rejection"],
  })
);
assert.equal(unsupportedDespiteLiteralEvidence.passed, false);
assert.equal(unsupportedDespiteLiteralEvidence.deterministicEvidenceValid, true);

const staleIdentity = evaluateVerifierResponse(
  corpus.cases[5],
  JSON.stringify({
    supported: false,
    claims: corpus.cases[5].claims,
    violations: ["The claim contradicts the source."],
  })
);
assert.equal(staleIdentity.passed, true);
assert.equal(staleIdentity.identityValid, false);

assert.deepEqual(parseVerifierOptions([]), {
  approved: false,
  maxCost: null,
  models: null,
  cases: null,
});
assert.deepEqual(parseVerifierOptions(["--yes", "--max-cost=0.05"]), {
  approved: true,
  maxCost: 0.05,
  models: null,
  cases: null,
});
assert.deepEqual(
  parseVerifierOptions([
    "--yes",
    "--max-cost=0.01",
    "--models=google/gemini-3.1-flash-lite,anthropic/claude-haiku-4.5",
    "--cases=rslint-go-supported",
  ]),
  {
    approved: true,
    maxCost: 0.01,
    models: ["google/gemini-3.1-flash-lite", "anthropic/claude-haiku-4.5"],
    cases: ["rslint-go-supported"],
  }
);
assert.throws(() => parseVerifierOptions(["--models="]), /models/i);
assert.throws(() => parseVerifierOptions(["--cases="]), /cases/i);
assert.throws(() => parseVerifierOptions(["--yes"]), /max-cost/i);
assert.throws(() => parseVerifierOptions(["--max-cost=0.05"]), /--yes/i);
assert.throws(() => parseVerifierOptions(["--yes", "--max-cost=0.51"]), /maximum/i);
assert.throws(() => parseVerifierOptions(["--unknown"]), /unknown/i);

const prompt = buildVerifierPrompt(corpus.cases[0]);
assert.match(prompt.system, /independent source verifier/i);
assert.match(prompt.user, /@rslint\/core/);
assert.doesNotMatch(prompt.user, /"expected"/);
assert.equal(prompt.maxTokens, 1_200);

const estimate = estimateVerifierRunCost(corpus.cases, [
  { prompt: 0.00000025, completion: 0.0000015 },
  { prompt: 0.000001, completion: 0.000005 },
]);
assert.equal(estimate.calls, 12);
assert.ok(estimate.maximumCost > 0);
assert.ok(estimate.maximumCost < 0.1);

const runnerSource = await readFile("scripts/tests/ai-verifier-bakeoff.test.ts", "utf8");
assert.match(runnerSource, /parseVerifierOptions/);
assert.match(runnerSource, /writeJsonExclusiveAtomic/);
assert.match(runnerSource, /maxRetries/);
assert.doesNotMatch(
  runnerSource,
  /generate-ai-content|generateComparison|generateWithGroundingValidation/
);

process.stdout.write("AI verifier bakeoff safety tests passed.\n");
