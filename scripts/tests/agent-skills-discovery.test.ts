import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { toolDefinitions, toolNames } from "../../workers/mcp/src/tool-definitions";

const expectedNames = [
  "search-packages",
  "compare-packages",
  "get-package-stats",
  "get-trending",
  "get-package-details",
];

assert.deepEqual(toolNames, expectedNames);

const indexPath = "public/.well-known/agent-skills/index.json";
assert.equal(existsSync(indexPath), true);

const index = JSON.parse(readFileSync(indexPath, "utf8"));
assert.equal(index.$schema, "https://schemas.agentskills.io/discovery/0.2.0/schema.json");
assert.equal(Array.isArray(index.skills), true);
assert.equal(index.skills.length, 5);
assert.deepEqual(
  index.skills.map((skill: { name: string }) => skill.name),
  expectedNames
);

for (const tool of toolDefinitions) {
  const skill = index.skills.find((item: { name: string }) => item.name === tool.name);
  assert.equal(Boolean(skill), true);
  assert.equal(skill.type, "skill-md");
  assert.equal(skill.description, tool.description);
  assert.equal(skill.url, `/.well-known/agent-skills/${tool.name}/SKILL.md`);
  assert.equal(skill.sha256, undefined);
  assert.match(skill.digest, /^sha256:[a-f0-9]{64}$/);

  const skillPath = join("public/.well-known/agent-skills", tool.name, "SKILL.md");
  assert.equal(existsSync(skillPath), true);
  const content = readFileSync(skillPath, "utf8");
  const digest = createHash("sha256").update(content).digest("hex");
  assert.equal(skill.digest, `sha256:${digest}`);
  assert.match(content, new RegExp(`name: ${escapeRegExp(tool.name)}`));
  assert.match(content, new RegExp(`description: ${escapeRegExp(tool.description)}`));
  assert.match(content, new RegExp(`# ${escapeRegExp(tool.name)}`));
  assert.match(content, /https:\/\/dp-mcp\.arasmehmet\.com\/mcp/);
  assert.match(content, new RegExp(`Tool name: \`${escapeRegExp(tool.name)}\``));
  assert.match(content, /## Input Schema/);
  assert.match(content, /## Example Invocation/);
  assert.match(content, /## Example Output/);
  assert.match(content, /No public rate limit is published in Phase 3/);
  assert.doesNotMatch(content, /OAuth|OIDC|Cloudflare Access|protected resource|premium/i);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
