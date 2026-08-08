import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  CORPUS_PATH,
  KNOWN_BAD_PATH,
  gradeExtractionAttempt,
  gradeWritingAttempt,
  loadEvalCorpus,
  loadKnownBadMutations,
  sha256File,
  type ExtractionFixture,
  type WritingFixture,
} from "../lib/facts-first-eval";

assert.equal(
  sha256File(CORPUS_PATH),
  "2b5ea0ed7ab3c54df21d9cb1676ccb7acab97657323f472f76a11de655a0504c"
);
assert.equal(
  sha256File(KNOWN_BAD_PATH),
  "c6bb56df3ef357e87bc8abbb44e6a1d4344192f59d440c3511aae10679972be5"
);

const corpusText = readFileSync(CORPUS_PATH, "utf8");
assert.doesNotMatch(corpusText, /"(?:apiKey|authorization|cookie|password|secret|token)"\s*:/iu);
assert.doesNotMatch(corpusText, /github_pat_/);
assert.doesNotMatch(corpusText, /PLACEHOLDER/);

const fixtures = loadEvalCorpus();
const banks = new Set(fixtures.map((fixture) => fixture.bank));
assert.deepEqual(banks, new Set(["capability", "regression"]));
const kinds = new Set(fixtures.map((fixture) => fixture.kind));
for (const kind of ["extraction", "package", "comparison", "category"] as const) {
  assert.ok(kinds.has(kind), `missing fixture kind ${kind}`);
}
for (const fixture of fixtures) {
  assert.equal(fixture.provenance.length > 0, true);
  if (fixture.kind === "extraction") {
    assert.equal(
      createHash("sha256").update(fixture.source.text).digest("hex"),
      fixture.source.hash,
      `source hash mismatch for ${fixture.id}`
    );
    const grade = gradeExtractionAttempt(fixture as ExtractionFixture, {
      candidates: fixture.referenceFacts.map((fact) => ({
        packageName: fact.packageName,
        claim: fact.claim,
        spanIds: fact.spanIds,
      })),
    });
    assert.equal(grade.pass, true, `reference extraction ${fixture.id} must pass: ${grade.violations.join("; ")}`);
  } else {
    const grade = gradeWritingAttempt(fixture as WritingFixture, { content: fixture.referenceContent });
    assert.equal(grade.pass, true, `reference writing ${fixture.id} must pass: ${grade.violations.join("; ")}`);
  }
}

const mutations = loadKnownBadMutations();
const fixturesById = new Map(fixtures.map((fixture) => [fixture.id, fixture]));
assert.ok(mutations.length >= 7);
for (const mutation of mutations) {
  const fixture = fixturesById.get(mutation.fixtureId);
  assert.ok(fixture, `mutation ${mutation.id} references unknown fixture ${mutation.fixtureId}`);
  const grade =
    mutation.kind === "extraction"
      ? gradeExtractionAttempt(fixture as ExtractionFixture, mutation.attempt)
      : gradeWritingAttempt(fixture as WritingFixture, mutation.attempt);
  assert.equal(
    grade.pass,
    false,
    `known-bad ${mutation.id} must fail: ${grade.violations.join("; ")}`
  );
  const gates = grade.gates as unknown as Record<string, boolean>;
  assert.equal(
    gates[mutation.expectedGate],
    false,
    `known-bad ${mutation.id} must fail gate ${mutation.expectedGate}`
  );
}

process.stdout.write("Facts-first eval grader tests passed\n");
