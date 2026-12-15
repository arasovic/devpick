import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildPackageFingerprint, hashGroundingText } from "../lib/package-grounding";
import type { VerifiedPackageFact } from "../lib/package-facts";
import type { PackageData } from "../lib/prompts";
import type {
  FactsFirstCategoryOverview,
  FactsFirstPackageSummary,
} from "../lib/ai-response-schemas";
import {
  buildCategoryGenerationTask,
  buildComparisonGenerationTask,
  buildFactFingerprintFromRow,
  buildPackageGenerationTask,
  buildPackagePersistValues,
  createContentAdapters,
  currentFactFingerprint,
  resolveGenerationMode,
  type TaskPolicies,
  type TaskFactRow,
  type TaskGroundingRow,
} from "../generate-ai-content";
import { packageSummaryInputSchema } from "../lib/ai-response-schemas";
import { assertKnownGenerationArgs } from "../lib/ai-generation-support";

const policies: TaskPolicies = {
  extractorModel: "google/gemini-2.5-flash-lite",
  verifierModel: "google/gemini-2.5-flash-lite",
  extractorPromptVersion: "v1",
  verifierPromptVersion: "v1",
};

assert.equal(resolveGenerationMode([]), "legacy");
assert.equal(resolveGenerationMode(["--dry-run"]), "legacy");
assert.equal(resolveGenerationMode(["--legacy"]), "legacy");
assert.equal(resolveGenerationMode(["--facts-first"]), "facts-first");
assert.doesNotThrow(() =>
  assertKnownGenerationArgs([
    "--",
    "--yes",
    "--legacy",
    "--only=comparisons,packages",
    "--tier=fast",
  ])
);
assert.throws(() => assertKnownGenerationArgs(["--dryrun", "--yes"]), /Unknown argument: --dryrun/);
assert.throws(() => assertKnownGenerationArgs(["--force"]), /Unknown argument: --force/);
assert.throws(() => assertKnownGenerationArgs(["--only=comparison"]), /--only accepts/);
assert.throws(() => assertKnownGenerationArgs(["--only="]), /--only accepts/);
assert.match(
  readFileSync("scripts/generate-ai-content.ts", "utf8"),
  /async function main\(\) \{\n\s+assertKnownGenerationArgs\(args\);/
);
assert.throws(() => resolveGenerationMode(["--legacy", "--facts-first"]), /cannot be combined/);

const fact: VerifiedPackageFact = {
  id: "fact-0123456789abcdef",
  packageName: "pkg",
  claim: "Pkg is a developer tool.",
  spanIds: ["span-0001-aaaaaaaaaaaa"],
};

const grounding: TaskGroundingRow = {
  packageVersion: "1.0.0",
  sourceHash: "hash-a",
};

const factRow: TaskFactRow = {
  packageVersion: "1.0.0",
  groundingFingerprint: buildPackageFingerprint("hash-a", hashGroundingText("")),
  sourceHash: "hash-a",
  spanAlgorithmVersion: "v1",
  factSchemaVersion: "v1",
  extractionModel: "google/gemini-2.5-flash-lite",
  extractionPromptVersion: "v1",
  verificationModel: "google/gemini-2.5-flash-lite",
  verificationPromptVersion: "v1",
  facts: [fact],
};

const packageData: PackageData = {
  name: "pkg",
  description: "A tool.",
  latestVersion: "1.0.0",
  weeklyDownloads: 100,
};

function buildPackageInput(overrides?: Partial<Parameters<typeof buildPackageGenerationTask>[0]>) {
  return {
    packageId: 1,
    packageName: "pkg",
    latestVersion: "1.0.0",
    grounding,
    factRow,
    editorialContext: "",
    policies,
    packageData,
    ...overrides,
  };
}

{
  const task = buildPackageGenerationTask(buildPackageInput());
  assert.equal(task.ok, true);
  if (!task.ok) throw new Error("unreachable");
  assert.equal(task.kind, "package");
  assert.equal(task.factsByPackage.size, 1);
  assert.equal(task.factsByPackage.get("pkg")?.[0]?.id, "fact-0123456789abcdef");
  assert.deepEqual(task.requiredAuditPaths({} as FactsFirstPackageSummary), [
    "summary",
    "whenToUse",
    "whenNotToUse",
  ]);
  assert.match(task.fingerprint, /^[a-f0-9]{64}$/u);
  const payload = {
    kind: "package" as const,
    packageNames: ["pkg"],
    facts: Object.fromEntries(task.factsByPackage),
    metrics: task.metrics,
  };
  const user = task.prompt.buildUserPrompt(payload);
  assert.match(user, /fact-0123456789abcdef/);
  assert.match(user, /Pkg is a developer tool/);
  assert.doesNotMatch(user, /README/i);
  assert.doesNotMatch(user, /sourceText/i);
}

{
  const task = buildPackageGenerationTask(buildPackageInput({ grounding: undefined }));
  assert.deepEqual(task, { ok: false, code: "missing_grounding" });
}

{
  const task = buildPackageGenerationTask(
    buildPackageInput({ grounding: { packageVersion: "0.9.0", sourceHash: "hash-a" } })
  );
  assert.deepEqual(task, { ok: false, code: "stale_grounding" });
}

{
  const task = buildPackageGenerationTask(buildPackageInput({ factRow: undefined }));
  assert.deepEqual(task, { ok: false, code: "missing_facts" });
}

{
  const task = buildPackageGenerationTask(
    buildPackageInput({
      factRow: { ...factRow, verificationModel: "openai/gpt-5.6-luna" },
    })
  );
  assert.deepEqual(task, { ok: false, code: "stale_facts" });
}

{
  const task = buildPackageGenerationTask(
    buildPackageInput({
      policies: { ...policies, extractorPromptVersion: "v2" },
    })
  );
  assert.deepEqual(task, { ok: false, code: "stale_facts" });
}

{
  const v2FactRow = { ...factRow, extractionPromptVersion: "v2", verificationPromptVersion: "v2" };
  const v2Policies = { ...policies, extractorPromptVersion: "v2", verifierPromptVersion: "v2" };
  const fingerprintInput = {
    latestVersion: "1.0.0",
    grounding,
    editorialHash: hashGroundingText(""),
  };
  assert.equal(
    currentFactFingerprint({ ...fingerprintInput, factRow: v2FactRow, policies: v2Policies }),
    buildFactFingerprintFromRow(v2FactRow, hashGroundingText("")),
    "staleness must accept facts written with the configured prompt versions"
  );
  assert.equal(
    currentFactFingerprint({ ...fingerprintInput, factRow, policies: v2Policies }),
    null,
    "staleness must reject facts written with an older prompt version"
  );
}

{
  const task = buildPackageGenerationTask(
    buildPackageInput({
      factRow: { ...factRow, facts: [{ id: "bad", packageName: "pkg", claim: "x" }] },
    })
  );
  assert.deepEqual(task, { ok: false, code: "invalid_facts" });
}

{
  const first = buildPackageGenerationTask(
    buildPackageInput({
      editorialContext: "ctx-a",
      factRow: {
        ...factRow,
        groundingFingerprint: buildPackageFingerprint("hash-a", hashGroundingText("ctx-a")),
      },
    })
  );
  const second = buildPackageGenerationTask(
    buildPackageInput({
      editorialContext: "ctx-b",
      factRow: {
        ...factRow,
        groundingFingerprint: buildPackageFingerprint("hash-a", hashGroundingText("ctx-b")),
      },
    })
  );
  assert.ok(first.ok && second.ok);
  assert.notEqual(first.fingerprint, second.fingerprint);
}

{
  const fingerprintA = buildFactFingerprintFromRow(factRow, "editorial-hash");
  const fingerprintB = buildFactFingerprintFromRow(
    { ...factRow, extractionModel: "openai/gpt-5.6-luna" },
    "editorial-hash"
  );
  assert.match(fingerprintA, /^[a-f0-9]{64}$/u);
  assert.notEqual(fingerprintA, fingerprintB);
}

{
  const task = buildComparisonGenerationTask({
    slug: "pkg-vs-other",
    packageA: {
      packageId: 1,
      name: "pkg",
      latestVersion: "1.0.0",
      grounding,
      factRow,
      data: packageData,
    },
    packageB: {
      packageId: 2,
      name: "other",
      latestVersion: "2.0.0",
      grounding: { packageVersion: "2.0.0", sourceHash: "hash-b" },
      factRow: {
        ...factRow,
        packageVersion: "2.0.0",
        sourceHash: "hash-b",
        groundingFingerprint: buildPackageFingerprint("hash-b", hashGroundingText("")),
        facts: [
          { ...fact, id: "fact-2345678901abcdef", packageName: "other", claim: "Other is a tool." },
        ],
      },
      data: { ...packageData, name: "other", latestVersion: "2.0.0" },
    },
    context: "ctx",
    policies,
  });
  assert.equal(task.ok, true);
  if (!task.ok) throw new Error("unreachable");
  assert.equal(task.factsByPackage.size, 2);
  assert.deepEqual(task.factsByPackage.get("pkg")?.[0]?.id, "fact-0123456789abcdef");
  assert.deepEqual(task.factsByPackage.get("other")?.[0]?.id, "fact-2345678901abcdef");
}

{
  const task = buildComparisonGenerationTask({
    slug: "pkg-vs-other",
    packageA: {
      packageId: 1,
      name: "pkg",
      latestVersion: "1.0.0",
      grounding,
      factRow,
      data: packageData,
    },
    packageB: {
      packageId: 2,
      name: "other",
      latestVersion: "2.0.0",
      grounding: { packageVersion: "2.0.0", sourceHash: "hash-b" },
      factRow: undefined,
      data: { ...packageData, name: "other", latestVersion: "2.0.0" },
    },
    context: "ctx",
    policies,
  });
  assert.equal(task.ok, false);
  if (task.ok) throw new Error("unreachable");
  assert.equal(task.code, "missing_facts");
  assert.equal(task.member, "other");
}

{
  const members = [
    { packageId: 1, name: "pkg-a", latestVersion: "1.0.0", grounding, factRow, data: packageData },
    {
      packageId: 2,
      name: "pkg-b",
      latestVersion: "2.0.0",
      grounding: { packageVersion: "2.0.0", sourceHash: "hash-b" },
      factRow: {
        ...factRow,
        packageVersion: "2.0.0",
        sourceHash: "hash-b",
        groundingFingerprint: buildPackageFingerprint("hash-b", hashGroundingText("")),
        facts: [
          { ...fact, id: "fact-2345678901abcdef", packageName: "pkg-b", claim: "B is a tool." },
        ],
      },
      data: { ...packageData, name: "pkg-b", latestVersion: "2.0.0" },
    },
  ];
  const task = buildCategoryGenerationTask({
    categoryId: 7,
    categorySlug: "tooling",
    categoryName: "Tooling",
    members,
    context: "",
    policies,
  });
  assert.equal(task.ok, true);
  if (!task.ok) throw new Error("unreachable");
  assert.equal(task.factsByPackage.size, 2);
  assert.deepEqual(task.requiredAuditPaths({} as FactsFirstCategoryOverview), ["overview"]);
}

{
  const task = buildCategoryGenerationTask({
    categoryId: 7,
    categorySlug: "tooling",
    categoryName: "Tooling",
    members: [
      {
        packageId: 1,
        name: "pkg-a",
        latestVersion: "1.0.0",
        grounding,
        factRow: undefined,
        data: packageData,
      },
    ],
    context: "",
    policies,
  });
  assert.equal(task.ok, false);
  if (task.ok) throw new Error("unreachable");
  assert.equal(task.code, "missing_facts");
  assert.equal(task.member, "pkg-a");
}

{
  const persistValues = buildPackagePersistValues({
    packageId: 1,
    content: {
      summary: "s",
      whenToUse: "- x",
      whenNotToUse: "- y",
      factReferences: [],
    },
    model: "google/gemini-2.5-flash-lite",
    fingerprint: "fp",
    version: "1.0.0",
  });
  assert.equal("groundedFacts" in persistValues, false);
  assert.equal(persistValues.summary, "s");
  assert.equal(persistValues.groundingFingerprint, "fp");
  assert.equal(persistValues.aiModel, "google/gemini-2.5-flash-lite");
}

const generatorSource = readFileSync("scripts/generate-ai-content.ts", "utf8");
assert.match(generatorSource, /buildPackageGenerationTask/);
assert.match(generatorSource, /generateGroundedContent/);
assert.match(generatorSource, /packageFacts/);
assert.doesNotMatch(generatorSource, /groundedFacts: data\.groundingClaims/);
assert.doesNotMatch(generatorSource, /generateWithGroundingValidation/);

{
  const writerPolicy = {
    role: "content_writer" as const,
    model: "google/gemini-2.5-flash-lite",
    reasoningEffort: null,
    maxInputPricePerMillion: 0.1,
    maxOutputPricePerMillion: 0.4,
    maxOutputTokens: 1024,
    promptVersion: "v1",
  };
  const auditorPolicy = { ...writerPolicy, role: "content_auditor" as const, maxOutputTokens: 512 };
  const fullOutput = {
    summary: "Summary text.",
    whenToUse: "- Use it when X.",
    whenNotToUse: "- Avoid it when Y.",
    factReferences: [
      { path: "summary", factIds: ["fact-0123456789abcdef"] },
      { path: "whenToUse", factIds: ["fact-0123456789abcdef"] },
      { path: "whenNotToUse", factIds: ["fact-0123456789abcdef"] },
    ],
  };
  let requestSeen: unknown = null;
  let responseContent = JSON.stringify(fullOutput);
  const client = {
    chat: {
      completions: {
        create: async (request: unknown) => {
          requestSeen = request;
          return {
            model: "google/gemini-2.5-flash-lite",
            choices: [
              {
                message: { content: responseContent },
                finish_reason: "stop",
              },
            ],
            usage: { prompt_tokens: 100, completion_tokens: 50, cost: 0.0001 },
          };
        },
      },
    },
  };
  const adapters = createContentAdapters({
    writerPolicy,
    auditorPolicy,
    client: client as unknown as Parameters<typeof createContentAdapters>[0]["client"],
    writerPreflight: { eligible: true, catalogModelId: "google/gemini-2.5-flash-lite" },
    auditorPreflight: { eligible: true, catalogModelId: "google/gemini-2.5-flash-lite" },
    onSpend: () => {},
  });
  const writer = adapters.writeFor("package");
  const call = await writer.write({
    prompt: {
      system: "system",
      buildUserPrompt: () => "user",
      buildCorrectionPrompt: () => "correction",
    },
    payload: { kind: "package", packageNames: ["pkg"], facts: { pkg: [fact] }, metrics: {} },
    schema: packageSummaryInputSchema,
  });
  assert.ok(requestSeen, "writer must issue a model request");
  const request = requestSeen as {
    response_format: {
      json_schema: {
        schema: {
          additionalProperties?: boolean;
          properties: {
            factReferences: {
              items: { properties: { factIds: { items: { enum?: string[] } } } };
            };
          };
        };
      };
    };
  };
  assert.equal(request.response_format.json_schema.schema.additionalProperties, false);
  assert.deepEqual(
    request.response_format.json_schema.schema.properties.factReferences.items.properties.factIds
      .items.enum,
    [fact.id]
  );
  const data = call.data as { factReferences?: unknown[] };
  assert.ok(Array.isArray(data.factReferences), "factReferences must survive the writer parse");
  assert.equal(data.factReferences.length, 3);

  const constrainedAdapters = createContentAdapters({
    writerPolicy,
    auditorPolicy,
    client: client as unknown as Parameters<typeof createContentAdapters>[0]["client"],
    writerPreflight: { eligible: true, catalogModelId: "google/gemini-2.5-flash-lite" },
    auditorPreflight: { eligible: true, catalogModelId: "google/gemini-2.5-flash-lite" },
    writerMaxInputBytes: 1,
    auditorMaxInputBytes: 1,
    onSpend: () => {},
  });
  await assert.rejects(
    () =>
      constrainedAdapters.writeFor("package").write({
        prompt: {
          system: "system",
          buildUserPrompt: () => "user",
          buildCorrectionPrompt: () => "correction",
        },
        payload: { kind: "package", packageNames: ["pkg"], facts: { pkg: [fact] }, metrics: {} },
        schema: packageSummaryInputSchema,
      }),
    /input_limit_exceeded/u
  );

  responseContent = JSON.stringify({
    assessments: [
      {
        path: "summary",
        supported: true,
        factIds: [fact.id],
        violationClass: "supported",
        explanation: "The summary follows from the cited fact.",
      },
    ],
  });
  await adapters.audit.audit({
    content: fullOutput,
    factsByPackage: new Map([["pkg", [fact]]]),
    metrics: {},
    requiredPaths: ["summary"],
  });
  const auditRequest = requestSeen as {
    response_format: {
      json_schema: {
        schema: {
          properties: {
            assessments: {
              items: {
                properties: { factIds: { items: { enum?: string[] } } };
              };
            };
          };
        };
      };
    };
  };
  assert.deepEqual(
    auditRequest.response_format.json_schema.schema.properties.assessments.items.properties.factIds
      .items.enum,
    [fact.id]
  );
}
