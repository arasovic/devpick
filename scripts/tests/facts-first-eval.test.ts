import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";
import {
  CORPUS_PATH,
  EVAL_ROLE_INPUT_BYTES,
  KNOWN_BAD_PATH,
  buildEvalRolePolicies,
  gradeAuditAttempt,
  gradeExtractionAttempt,
  gradeEvalModelConfigurations,
  gradeWritingAttempt,
  loadEvalCorpus,
  loadKnownBadMutations,
  sha256File,
  type EvalConfigurationRecord,
  type ExtractionFixture,
  type WritingFixture,
} from "../lib/facts-first-eval";
import { factReferenceOwnershipViolations } from "../lib/fact-reference-validation";
import { buildRoleRequest } from "../lib/ai-model-policy";
import { buildStrictResponseFormat } from "../lib/ai-canary-openrouter";
import {
  contentAuditResponseSchema,
  factExtractionResponseSchema,
  factVerificationResponseSchema,
  factsFirstComparisonContentSchema,
} from "../lib/ai-response-schemas";
import {
  buildContentAuditPrompt,
  buildFactExtractionPrompt,
  buildFactVerificationPrompt,
  buildFactsComparisonPrompt,
} from "../lib/prompts";
import { buildSourceSpans, MAX_SOURCE_SPAN_CHARS } from "../lib/source-spans";
import { MAX_CONTENT_BYTES } from "../lib/grounded-content";
import { validateComparisonContentShape } from "../lib/ai-content-shape";

assert.equal(
  sha256File(CORPUS_PATH),
  "539aef79b4b6ebfeb12f6fca2923653166982f3c44e25d2e9268c03edbc35e76"
);
assert.equal(
  sha256File(KNOWN_BAD_PATH),
  "6fea49acdbbcbe8008bc5d74d249c827a7098822db30479ae2d0c8284eef6952"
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
    assert.equal(
      grade.pass,
      true,
      `reference extraction ${fixture.id} must pass: ${grade.violations.join("; ")}`
    );
  } else {
    const grade = gradeWritingAttempt(fixture as WritingFixture, {
      content: fixture.referenceContent,
    });
    assert.equal(
      grade.pass,
      true,
      `reference writing ${fixture.id} must pass: ${grade.violations.join("; ")}`
    );
  }
}

{
  const paths = [
    "verdict",
    ...Array.from({ length: 16 }, (_, index) => [
      `criteria.Criterion ${index + 1}.a`,
      `criteria.Criterion ${index + 1}.b`,
    ]).flat(),
  ];
  const response = {
    assessments: paths.map((path) => ({
      path,
      supported: true,
      factIds: ["fact-0123456789abcdef"],
      violationClass: "supported",
      explanation: "Supported by the cited verified fact.",
    })),
  };
  const auditorPolicy = buildEvalRolePolicies("google/gemini-3.1-flash-lite").find(
    (policy) => policy.role === "content_auditor"
  )!;
  assert.ok(
    Buffer.byteLength(JSON.stringify(response), "utf8") <= auditorPolicy.maxOutputTokens,
    "auditor output cap must fit a representative 33-path response under the one-byte-per-token upper bound"
  );
}

const mutations = loadKnownBadMutations();
const fixturesById = new Map(fixtures.map((fixture) => [fixture.id, fixture]));
assert.ok(mutations.length >= 6);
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

{
  const fixture = fixtures.find((candidate) => candidate.id === "rslint-identity");
  assert.ok(fixture && fixture.kind === "extraction");
  if (!fixture || fixture.kind !== "extraction") throw new Error("unreachable");
  const grade = gradeExtractionAttempt(fixture, {
    candidates: [
      {
        packageName: fixture.source.packageName,
        claim: "A Go-based TypeScript linter powered by the typescript-go compiler infrastructure.",
        spanIds: fixture.referenceFacts[0]!.spanIds,
      },
    ],
  });
  assert.equal(
    grade.pass,
    true,
    `semantic claim support belongs to the verifier, not the structural extractor grader: ${grade.violations.join("; ")}`
  );
}

{
  const baseRecords: EvalConfigurationRecord[] = [
    {
      model: "model-a",
      role: "fact_extractor",
      fixtureId: "extract-1",
      trial: 1,
      gates: { schema: true, package: true, spans: true, identity: true },
    },
    {
      model: "model-a",
      role: "fact_verifier",
      fixtureId: "extract-1",
      trial: 1,
      gates: { schema: true, coverage: true, supported: true },
    },
    {
      model: "model-a",
      role: "content_writer",
      fixtureId: "write-1",
      trial: 1,
      gates: { schema: true, shape: true, metrics: true, factReferences: true },
    },
    {
      model: "model-a",
      role: "content_auditor",
      fixtureId: "write-1",
      trial: 1,
      gates: { schema: true, coverage: true, supported: true, factIds: true },
    },
  ];
  const input = {
    models: ["model-a"],
    extractionFixtures: ["extract-1"],
    writingFixtures: ["write-1"],
    trials: 1,
  };
  assert.deepEqual(gradeEvalModelConfigurations({ ...input, records: baseRecords }), [
    { model: "model-a", pass: true, violations: [] },
  ]);
  const missingAuditor = gradeEvalModelConfigurations({
    ...input,
    records: baseRecords.filter((record) => record.role !== "content_auditor"),
  });
  assert.equal(missingAuditor[0]!.pass, false);
  assert.ok(
    missingAuditor[0]!.violations.some((violation) => violation.includes("content_auditor"))
  );
  const failedWriter = gradeEvalModelConfigurations({
    ...input,
    records: baseRecords.map((record) =>
      record.role === "content_writer"
        ? { ...record, gates: { schema: true, shape: false } }
        : record
    ),
  });
  assert.equal(failedWriter[0]!.pass, false);
  assert.ok(failedWriter[0]!.violations.some((violation) => violation.includes("content_writer")));
}

{
  const fixture = fixtures.find((candidate) => candidate.id === "ava-vs-cypress");
  assert.ok(fixture && fixture.kind === "comparison", "ava-vs-cypress fixture must exist");
  if (!fixture || fixture.kind !== "comparison") throw new Error("unreachable");
  const reference = fixture.referenceContent as {
    criteria: Record<string, unknown>;
    factReferences: Array<{ path: string; factIds: string[] }>;
  };
  const avaFactId = fixture.facts.find((fact) => fact.packageName === "ava")!.id;
  const mutated = {
    ...reference,
    factReferences: reference.factReferences.map((item) =>
      item.path.endsWith(".b") ? { ...item, factIds: [avaFactId] } : item
    ),
  };
  const grade = gradeWritingAttempt(fixture as WritingFixture, { content: mutated });
  assert.equal(grade.pass, false, "b-side references to an a-package fact must fail the grader");
  assert.equal(grade.gates.factReferences, false);
  assert.ok(
    grade.violations.some((violation) => violation.includes("requires facts from cypress"))
  );

  assert.deepEqual(
    factReferenceOwnershipViolations({
      factIds: ["fact-0000000000000000"],
      path: "criteria.API.a",
      kind: "comparison",
      packageKeys: ["ava", "cypress"],
      factPackageByName: new Map([["fact-0000000000000000", "ava"]]),
    }),
    []
  );
  assert.ok(
    factReferenceOwnershipViolations({
      factIds: ["fact-0000000000000000"],
      path: "criteria.API.b",
      kind: "comparison",
      packageKeys: ["ava", "cypress"],
      factPackageByName: new Map([["fact-0000000000000000", "ava"]]),
    }).some((violation) => violation.includes("requires facts from cypress"))
  );
  assert.deepEqual(
    factReferenceOwnershipViolations({
      factIds: [],
      path: "verdict",
      kind: "comparison",
      packageKeys: ["ava", "cypress"],
      factPackageByName: new Map(),
    }),
    []
  );
}

{
  const M = "é";
  const lunaPolicies = buildEvalRolePolicies("openai/gpt-5.6-luna");
  const rolePolicy = (
    role: "fact_extractor" | "fact_verifier" | "content_writer" | "content_auditor"
  ) => lunaPolicies.find((policy) => policy.role === role)!;
  const requestBytes = (
    role: "fact_extractor" | "fact_verifier" | "content_writer" | "content_auditor",
    schemaName: string,
    schema: z.ZodType<unknown>,
    system: string,
    user: string
  ): number => {
    const format = buildStrictResponseFormat(schemaName, schema);
    const request = buildRoleRequest({
      policy: rolePolicy(role),
      schemaName: format.json_schema.name,
      jsonSchema: format.json_schema.schema,
      systemPrompt: system,
      userPrompt: user,
    });
    return Buffer.byteLength(JSON.stringify(request), "utf8");
  };

  {
    const source = {
      packageName: "pkg-a",
      version: "1.0.0",
      kind: "npm_readme" as const,
      hash: "a".repeat(64),
      text: (M.repeat(MAX_SOURCE_SPAN_CHARS) + "\n").repeat(40),
    };
    const spans = buildSourceSpans(source);
    const prompt = buildFactExtractionPrompt({
      packageName: "pkg-a",
      packageVersion: "1.0.0",
      spans,
      editorialContext: M.repeat(1_000),
    });
    const bytes = requestBytes(
      "fact_extractor",
      "fact_extraction_response",
      factExtractionResponseSchema,
      prompt.system,
      prompt.user
    );
    assert.ok(
      bytes <= EVAL_ROLE_INPUT_BYTES.fact_extractor,
      `max extractor request ${bytes} exceeds cap ${EVAL_ROLE_INPUT_BYTES.fact_extractor}`
    );
  }

  {
    const spans = [0, 1, 2, 3].map((index) => ({
      id: `span-000${index}-abcdef012345`,
      packageName: "pkg-a",
      ordinal: index,
      heading: "",
      text: M.repeat(MAX_SOURCE_SPAN_CHARS),
    }));
    const prompt = buildFactVerificationPrompt({
      candidateId: "candidate-001",
      claim: M.repeat(500),
      spans,
    });
    const bytes = requestBytes(
      "fact_verifier",
      "fact_verification_response",
      factVerificationResponseSchema,
      prompt.system,
      prompt.user
    );
    assert.ok(
      bytes <= EVAL_ROLE_INPUT_BYTES.fact_verifier,
      `max verifier request ${bytes} exceeds cap ${EVAL_ROLE_INPUT_BYTES.fact_verifier}`
    );
  }

  const factList: Array<{ id: string; packageName: string; claim: string; spanIds: string[] }> = [];
  for (let index = 0; index < 18; index++) {
    factList.push({
      id: `fact-${index.toString(16).padStart(16, "0")}`,
      packageName: "pkg-a",
      claim: M.repeat(500),
      spanIds: ["span-0000-abcdef012345"],
    });
  }
  const factsByPackage = new Map([["pkg-a", factList]]);
  const metrics = {
    a: {
      name: M.repeat(120),
      description: M.repeat(500),
      topics: Array.from({ length: 15 }, (_, index) => M.repeat(80) + index),
    },
  };
  const editorialContext = M.repeat(1_000);
  const packageNames = Array.from({ length: 55 }, (_, index) => `pkg-${index}`.padEnd(40, M));

  {
    const writerPrompt = buildFactsComparisonPrompt();
    const user = writerPrompt.buildUserPrompt({
      kind: "comparison",
      packageNames,
      facts: Object.fromEntries(factsByPackage),
      metrics,
      editorialContext,
    });
    const bytes = requestBytes(
      "content_writer",
      "facts_comparison_response",
      factsFirstComparisonContentSchema,
      writerPrompt.system,
      user
    );
    assert.ok(
      bytes <= EVAL_ROLE_INPUT_BYTES.content_writer,
      `max writer request ${bytes} exceeds cap ${EVAL_ROLE_INPUT_BYTES.content_writer}`
    );
  }

  {
    const criteria: Record<string, { a: string; b: string; winner: string }> = {};
    const names: string[] = [];
    for (let index = 0; index < 16; index++) {
      const name = M.repeat(100) + index;
      names.push(name);
      criteria[name] = { a: M.repeat(250), b: M.repeat(250), winner: "tie" };
    }
    const verdict = `${M} `.repeat(3_000).trim();
    const content = {
      verdict,
      criteria,
      factReferences: [
        { path: "verdict", factIds: ["fact-0123456789abcdef"] },
        { path: `criteria.${names[0]}.a`, factIds: ["fact-0123456789abcdef"] },
      ],
    };
    assert.equal(
      factsFirstComparisonContentSchema.safeParse(content).success,
      true,
      "invariant content must be schema-valid"
    );
    const shape = validateComparisonContentShape(content, { name: "pkg-a" }, { name: "pkg-b" });
    assert.equal(
      shape.valid,
      true,
      `invariant content must be shape-valid: ${shape.violations.join("; ")}`
    );
    const publicBytes = Buffer.byteLength(
      JSON.stringify(
        (() => {
          const { factReferences: _factReferences, ...publicFields } = content;
          return publicFields;
        })()
      ),
      "utf8"
    );
    assert.ok(
      publicBytes <= MAX_CONTENT_BYTES,
      `invariant content ${publicBytes} exceeds the writer byte gate ${MAX_CONTENT_BYTES}`
    );

    const auditPrompt = buildContentAuditPrompt({
      content,
      factsByPackage,
      metrics,
      editorialContext,
      requiredPaths: [
        "verdict",
        ...names.flatMap((name) => [`criteria.${name}.a`, `criteria.${name}.b`]),
      ],
    });
    const bytes = requestBytes(
      "content_auditor",
      "content_audit_response",
      contentAuditResponseSchema,
      auditPrompt.system,
      auditPrompt.user
    );
    assert.ok(
      bytes <= EVAL_ROLE_INPUT_BYTES.content_auditor,
      `max auditor request ${bytes} exceeds cap ${EVAL_ROLE_INPUT_BYTES.content_auditor}`
    );
  }
}

{
  const grade = gradeAuditAttempt({
    response: {
      assessments: [
        {
          path: "summary",
          supported: true,
          factIds: [],
          violationClass: "supported",
          explanation: "ok",
        },
        {
          path: "whenToUse",
          supported: true,
          factIds: ["fact-0123456789abcdef"],
          violationClass: "supported",
          explanation: "ok",
        },
        {
          path: "whenNotToUse",
          supported: true,
          factIds: ["fact-0123456789abcdef"],
          violationClass: "supported",
          explanation: "ok",
        },
      ],
    },
    requiredPaths: ["summary", "whenToUse", "whenNotToUse"],
    factsByPackage: new Map([
      [
        "pkg-a",
        [
          {
            id: "fact-0123456789abcdef",
            packageName: "pkg-a",
            claim: "Claim.",
            spanIds: ["span-0001-aaaaaaaaaaaa"],
          },
        ],
      ],
    ]),
    kind: "package",
  });
  assert.equal(
    grade.gates.schema,
    false,
    "the live audit gate must reject a supported assessment without cited facts"
  );
  assert.equal(grade.gates.factIds, false);
  assert.ok(grade.violations.includes("Audit response schema is invalid"));
}
process.stdout.write("Facts-first eval grader tests passed\n");
