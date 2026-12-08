import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { toInputJsonSchema } from "../workers/mcp/src/json-schema";
import { toolDefinitions } from "../workers/mcp/src/tool-definitions";

const outputRoot = "public/.well-known/agent-skills";
const endpoint = "https://dp-mcp.arasmehmet.com/mcp";

const examples: Record<string, { input: unknown; output: unknown }> = {
  "search-packages": {
    input: { query: "redux", limit: 5 },
    output: { count: 1, packages: [{ name: "redux", weeklyDownloads: 10000000 }] },
  },
  "compare-packages": {
    input: { packageA: "redux", packageB: "zustand" },
    output: { packageA: "redux", packageB: "zustand", comparisonAvailable: true },
  },
  "get-package-stats": {
    input: { name: "react" },
    output: { name: "react", weeklyDownloads: 25000000, status: "active" },
  },
  "get-trending": {
    input: { category: "state-management", limit: 10 },
    output: { category: "state-management", packages: [] },
  },
  "get-package-details": {
    input: { name: "vite" },
    output: { name: "vite", categories: [], relatedComparisons: [] },
  },
};

const index = {
  $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
  skills: [] as Array<{
    name: string;
    type: "skill-md";
    description: string;
    url: string;
    digest: string;
  }>,
};

await mkdir(outputRoot, { recursive: true });

for (const tool of toolDefinitions) {
  const directory = join(outputRoot, tool.name);
  await mkdir(directory, { recursive: true });

  const content = buildSkillMarkdown(tool);
  const path = join(directory, "SKILL.md");
  await writeFile(path, content);

  const digest = createHash("sha256").update(content).digest("hex");
  index.skills.push({
    name: tool.name,
    type: "skill-md",
    description: tool.description,
    url: `/.well-known/agent-skills/${tool.name}/SKILL.md`,
    digest: `sha256:${digest}`,
  });
}

await writeFile(join(outputRoot, "index.json"), `${JSON.stringify(index, null, 2)}\n`);

function buildSkillMarkdown(tool: (typeof toolDefinitions)[number]): string {
  const schema = toInputJsonSchema(tool.inputSchema);
  const example = examples[tool.name];

  return [
    "---",
    `name: ${tool.name}`,
    `description: ${tool.description}`,
    "---",
    "",
    `# ${tool.name}`,
    "",
    "## What It Does",
    "",
    tool.description,
    "",
    "## MCP Transport",
    "",
    `- Endpoint: \`${endpoint}\``,
    "- Transport: `streamable-http`",
    `- Tool name: \`${tool.name}\``,
    "",
    "## Input Schema",
    "",
    "```json",
    JSON.stringify(schema, null, 2),
    "```",
    "",
    "## Example Invocation",
    "",
    "```json",
    JSON.stringify(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: tool.name,
          arguments: example.input,
        },
      },
      null,
      2
    ),
    "```",
    "",
    "## Example Output",
    "",
    "```json",
    JSON.stringify(example.output, null, 2),
    "```",
    "",
    "## Rate Limits",
    "",
    "No public rate limit is published in Phase 3.",
    "",
  ].join("\n");
}
