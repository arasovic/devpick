import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  AI_CANARY_SCHEMA_VERSION,
  buildCanaryRunPaths,
  canaryGenerationCheckpointSchema,
  canaryManifestSchema,
  canarySourcesSchema,
  canaryVerificationCheckpointSchema,
  hashCanonicalJson,
  readJsonFile,
  renderCanaryReport,
  writeJsonAtomic,
  writeJsonExclusiveAtomic,
  writeTextAtomic,
} from "../lib/ai-canary-artifacts";

const runId = "2026-08-08T20-00-00-000Z";
const sampleId = "rslint-core-vs-ultracite";
const generatorId = "rslint-core-vs-ultracite--111111111111";
const verifierId = "222222222222";
const attemptId = "2026-08-08T20-01-00-000Z";
const sourceHash = "a".repeat(64);
const sourceSetHash = "b".repeat(64);
const promptHash = "c".repeat(64);
const verifierPromptHash = "d".repeat(64);

const modelConfig = {
  model: "x-ai/grok-4.3",
  reasoningEffort: "medium" as const,
  maxOutputTokens: 3_500,
  maxPrice: { prompt: 0.00000125, completion: 0.0000025 },
};

const manifest = canaryManifestSchema.parse({
  schemaVersion: AI_CANARY_SCHEMA_VERSION,
  runId,
  createdAt: "2026-08-08T20:00:00.000Z",
  samples: [{ id: sampleId, packageA: "@rslint/core", packageB: "ultracite" }],
  generators: [modelConfig],
  allowedVerifiers: [{ ...modelConfig, model: "google/gemini-3.1-flash-lite" }],
  promptVersions: { generation: "comparison-v1", verification: "grounding-v1" },
  generationPromptHashes: { [generatorId]: promptHash },
  sourceSetHash,
  budgets: { generation: 0.1, verification: 0.05 },
});

const sources = canarySourcesSchema.parse({
  schemaVersion: AI_CANARY_SCHEMA_VERSION,
  runId,
  sourceSetHash,
  sources: [
    {
      packageName: "@rslint/core",
      packageVersion: "0.7.3",
      kind: "npm_readme",
      url: "https://registry.npmjs.org/%40rslint%2Fcore",
      hash: sourceHash,
      text: "Rslint is written in Go and powered by typescript-go.",
    },
  ],
});

const generation = canaryGenerationCheckpointSchema.parse({
  schemaVersion: AI_CANARY_SCHEMA_VERSION,
  runId,
  checkpointId: generatorId,
  sampleId,
  request: modelConfig,
  promptHash,
  sourceSetHash,
  startedAt: "2026-08-08T20:00:00.000Z",
  finishedAt: "2026-08-08T20:00:10.000Z",
  rawResponse: '{"verdict":"Grounded verdict"}',
  parsedContent: {
    verdict: "Grounded verdict",
    criteria: { Runtime: { a: "Go", b: "Preset", winner: "a" } },
    groundingClaims: [
      {
        packageName: "@rslint/core",
        claim: "Rslint is written in Go.",
        evidence: "Rslint is written in Go",
      },
    ],
  },
  finishReason: "stop",
  usage: { promptTokens: 1_000, completionTokens: 500 },
  cost: { projected: 0.01, observed: 0.0025, currency: "USD" },
  durationMs: 10_000,
  error: null,
  localGates: {
    schema: true,
    shape: true,
    identity: true,
    metrics: true,
    literalEvidence: true,
    eligibleForVerification: true,
    violations: [],
  },
  verifierPromptHash,
});

const verification = canaryVerificationCheckpointSchema.parse({
  schemaVersion: AI_CANARY_SCHEMA_VERSION,
  runId,
  generatorCheckpointId: generatorId,
  verifierId,
  attemptId,
  request: { ...modelConfig, model: "google/gemini-3.1-flash-lite" },
  promptHash: verifierPromptHash,
  sourceSetHash,
  startedAt: "2026-08-08T20:01:00.000Z",
  finishedAt: "2026-08-08T20:01:03.000Z",
  rawResponse: '{"supported":true,"claims":[],"violations":[]}',
  parsedVerification: {
    supported: true,
    claims: [
      {
        packageName: "@rslint/core",
        claim: "Rslint is written in Go.",
        evidence: "Rslint is written in Go",
      },
    ],
    violations: [],
  },
  usage: { promptTokens: 600, completionTokens: 120 },
  cost: { projected: 0.004, observed: 0.0008, currency: "USD" },
  durationMs: 3_000,
  error: null,
  deterministicEvidence: { valid: true, violations: [] },
  status: "pass",
});

assert.equal(AI_CANARY_SCHEMA_VERSION, 2);
assert.equal(
  hashCanonicalJson({ b: 2, a: 1 }),
  "43258cff783fe7036d8a43033f830adfc60ec037382473548ac742b888292777"
);
assert.equal(hashCanonicalJson({ b: 2, a: 1 }), hashCanonicalJson({ a: 1, b: 2 }));
assert.throws(() => hashCanonicalJson({ value: undefined }), /Unsupported canonical JSON value/);
assert.throws(() => hashCanonicalJson(Number.POSITIVE_INFINITY), /finite/);

const pathRoot = resolve("artifacts-test-root");
const paths = buildCanaryRunPaths(pathRoot, runId);
assert.equal(paths.runDirectory, resolve(pathRoot, runId));
assert.equal(
  paths.generation(generatorId),
  resolve(pathRoot, runId, "generations", `${generatorId}.json`)
);
assert.equal(
  paths.verification(generatorId, verifierId, attemptId),
  resolve(pathRoot, runId, "verifications", generatorId, verifierId, `${attemptId}.json`)
);
for (const unsafeId of ["", "..", "a..b", "../escape", "a/b", "a\\b"]) {
  assert.throws(() => buildCanaryRunPaths(pathRoot, unsafeId), /safe artifact identifier/);
}
assert.throws(() => paths.generation("a/b"), /safe artifact identifier/);
assert.throws(() => paths.verification(generatorId, verifierId, ".."), /safe artifact identifier/);

assert.throws(
  () =>
    canarySourcesSchema.parse({
      ...sources,
      sources: [{ ...sources.sources[0], authorization: "secret" }],
    }),
  /unrecognized/i
);
assert.throws(
  () =>
    canarySourcesSchema.parse({
      ...sources,
      sources: [{ ...sources.sources[0], text: "x".repeat(24_001) }],
    }),
  /too big/i
);

const temporaryRoot = await mkdtemp(join(tmpdir(), "devpick-ai-canary-artifacts-"));
try {
  const temporaryPaths = buildCanaryRunPaths(temporaryRoot, runId);
  await writeJsonAtomic(temporaryPaths.manifest, manifest, canaryManifestSchema);
  assert.deepEqual(await readJsonFile(temporaryPaths.manifest, canaryManifestSchema), manifest);

  const replacedManifest = { ...manifest, budgets: { generation: 0.2, verification: 0.05 } };
  await writeJsonAtomic(temporaryPaths.manifest, replacedManifest, canaryManifestSchema);
  assert.deepEqual(
    await readJsonFile(temporaryPaths.manifest, canaryManifestSchema),
    replacedManifest
  );

  await writeJsonExclusiveAtomic(temporaryPaths.sources, sources, canarySourcesSchema);
  await assert.rejects(
    writeJsonExclusiveAtomic(
      temporaryPaths.sources,
      { ...sources, sourceSetHash: "e".repeat(64) },
      canarySourcesSchema
    ),
    /already exists/
  );
  assert.deepEqual(await readJsonFile(temporaryPaths.sources, canarySourcesSchema), sources);

  await writeJsonExclusiveAtomic(
    temporaryPaths.generation(generatorId),
    generation,
    canaryGenerationCheckpointSchema
  );
  await writeJsonExclusiveAtomic(
    temporaryPaths.verification(generatorId, verifierId, attemptId),
    verification,
    canaryVerificationCheckpointSchema
  );

  await assert.rejects(
    writeJsonAtomic(
      resolve(temporaryRoot, "invalid.json"),
      { ...manifest, schemaVersion: 3 },
      canaryManifestSchema
    )
  );

  const report = renderCanaryReport({
    manifest: replacedManifest,
    sources,
    generations: [generation],
    verifications: [verification],
  });
  assert.match(report, /x-ai\/grok-4\.3/);
  assert.match(report, /google\/gemini-3\.1-flash-lite/);
  assert.match(report, /Generation cost: \$0\.0025/);
  assert.match(report, /Verification cost: \$0\.0008/);
  assert.match(report, /schema: pass/);
  assert.match(report, /literal evidence: pass/);

  await writeFile(temporaryPaths.report, "interrupted report", "utf8").catch(async () => {
    await writeTextAtomic(temporaryPaths.report, "interrupted report");
  });
  await writeTextAtomic(temporaryPaths.report, report);
  assert.equal(await readFile(temporaryPaths.report, "utf8"), report);

  const remainingFiles = await readdir(temporaryPaths.runDirectory, { recursive: true });
  assert.equal(
    remainingFiles.some((name) => name.endsWith(".tmp")),
    false
  );
  await assert.rejects(readJsonFile(temporaryPaths.report, canaryManifestSchema), /JSON/);
} finally {
  await rm(temporaryRoot, { recursive: true, force: true });
}

process.stdout.write("AI canary artifact tests passed\n");
