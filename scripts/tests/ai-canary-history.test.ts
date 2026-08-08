import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const artifactDirectory = resolve("artifacts/ai-versus-canary");
const indexPath = resolve("docs/research/ai-canary-results-2026-08-08.md");

const expectedArtifacts = new Map([
  [
    "2026-08-08T14-45-48-177Z.json",
    "5f4b598511a62b5aafe4ac4e48001ae9b21ebf07c00255c9b35631fda0f44eac",
  ],
  [
    "2026-08-08T14-45-48-177Z.md",
    "eb6a614a001807bed251db1c58792db5b8b46d2b7db2b3574d4458b657a86b67",
  ],
  [
    "2026-08-08T15-59-07-324Z.json",
    "b3da8bfda89526666fca9b22c4295432eb8dc5c65676e21952bbc422e3895765",
  ],
  [
    "2026-08-08T15-59-07-324Z.md",
    "cb5bd91b2e151e3bcdee62450b839b999f56fff424cd63f9c46eb9c39275c160",
  ],
  [
    "2026-08-08T16-02-23-742Z.json",
    "a867d6d5cfc24d37d6c6aa62860e89e5cf7ef5d6c4e125cffe3e7c785f0b060c",
  ],
  [
    "2026-08-08T16-02-23-742Z.md",
    "137a5f597a88387a0b6f70e55f111daa3be1e396f4c571313511e7efe69b042f",
  ],
  [
    "2026-08-08T16-06-41-126Z.json",
    "71a46f08d231f87665cb0dac5a58b6b764380682aa757a00782794eef842997a",
  ],
  [
    "2026-08-08T16-06-41-126Z.md",
    "080070d51eee72ffca329ce24253a76df16f40e7a41982b104220cef4036dcb7",
  ],
  [
    "2026-08-08T16-15-19-374Z.json",
    "f9d6b79c6314b967ba0f1dbba4e17f8f7781e1893bac0b08bf3a9ce8438b28f8",
  ],
  [
    "2026-08-08T16-15-19-374Z.md",
    "810c5cee355e44ad2f6ffa196d1ed1f972ccc4894ac015138ebb36bb5920bfe8",
  ],
  [
    "2026-08-08T16-18-03-838Z.json",
    "5449e375b7433eec092d16224105b9833d537d3ace901fde6cca3c151ef671fe",
  ],
  [
    "2026-08-08T16-18-03-838Z.md",
    "2ddface4b8a9de4a94858bd55d17a142b9cfbd02e6a2b14ff0d0d0d1af19015b",
  ],
  [
    "2026-08-08T18-02-20-374Z.json",
    "c0d43ca80cff637de557f44d6dee81029b6d8814ac3b11a725f32bd224a67816",
  ],
  [
    "2026-08-08T18-02-20-374Z.md",
    "93da3457a458c1ec509e863c8af57fe317db8b0165e17dd3a6817fe49ed4b9bd",
  ],
  [
    "2026-08-08T19-59-40-195Z.json",
    "69a6696e91c3f8c8934e3f8431471788c077193271324665f8ded66d05e3f73f",
  ],
  [
    "2026-08-08T19-59-40-195Z.md",
    "302f13c0621dabdd0f7bea689d87a57e79fd1d2fd6d44d25f925867a6c59be2d",
  ],
]);

function sha256(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

const flatArtifacts = readdirSync(artifactDirectory)
  .filter((name) => /\.json$|\.md$/u.test(name))
  .sort();
assert.deepEqual(flatArtifacts, [...expectedArtifacts.keys()].sort());

const index = readFileSync(indexPath, "utf8");

for (const [filename, expectedHash] of expectedArtifacts) {
  const artifactPath = resolve(artifactDirectory, filename);
  const content = readFileSync(artifactPath);
  const text = content.toString("utf8");
  const tracked = spawnSync("git", ["ls-files", "--error-unmatch", artifactPath], {
    cwd: process.cwd(),
    encoding: "utf8",
  });

  assert.equal(tracked.status, 0, `${filename} must be tracked by git`);
  assert.equal(sha256(text), expectedHash, `${filename} must remain byte-identical`);
  assert.doesNotMatch(text, /"(?:apiKey|authorization|cookie|password|secret|token)"\s*:/iu);
  assert.doesNotMatch(text, /\bBearer\s+[A-Za-z0-9._~-]{16,}/iu);
  assert.ok(index.includes(filename), `${filename} must be linked from the research index`);

  const runId = filename.replace(/\.(?:json|md)$/u, "");
  if (filename.endsWith(".json")) {
    const parsed = JSON.parse(text) as { runId?: unknown };
    assert.equal(parsed.runId, runId);
  } else {
    assert.ok(text.includes(`Run: \`${runId}\``));
  }
}

for (const runId of new Set([...expectedArtifacts.keys()].map((name) => name.split(".")[0]))) {
  assert.match(
    index,
    new RegExp(
      `\\| \\x60${runId}\\x60 \\|[^\\n]+\\| (?:Eligible|Partial|Historical only)\\s+\\|`,
      "u"
    ),
    `${runId} must have an evidence classification`
  );
}

process.stdout.write("AI canary history tests passed\n");
