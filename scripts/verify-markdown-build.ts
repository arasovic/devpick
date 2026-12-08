import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dist = "dist";

interface MarkdownBuildCheck {
  path: string;
  includes: readonly string[];
  excludes?: readonly string[];
}

const checks: MarkdownBuildCheck[] = [
  {
    path: "index.md",
    includes: ["# devpick", "## Popular comparisons", "## Popular packages"],
  },
  {
    path: "redux-vs-zustand.md",
    includes: ["# redux vs zustand", "## Metrics", "## Verdict"],
  },
  {
    path: "pkg/redux.md",
    includes: ["# redux", "## Metrics", "## Comparisons"],
  },
  {
    path: "pkg/@reduxjs/toolkit.md",
    includes: ["# @reduxjs/toolkit", "## Metrics"],
  },
  {
    path: "best/state-management.md",
    includes: ["# State Management", "## Top picks", "## Comparisons in this category"],
  },
  {
    path: "best.md",
    includes: ["# All Categories", "## Categories"],
  },
  {
    path: "comparisons.md",
    includes: ["# All Comparisons"],
  },
  {
    path: "packages.md",
    includes: ["# All Packages"],
  },
  {
    path: "about.md",
    includes: ["# About devpick", "## Data sources"],
  },
  {
    path: "llms.txt",
    includes: [
      "# devpick",
      "## Site structure",
      "## Markdown variant",
      "## Agent surface (MCP)",
      "https://dp-mcp.arasmehmet.com/mcp",
      "search-packages",
      "compare-packages",
      "get-package-stats",
      "get-trending",
      "get-package-details",
      "## Categories",
    ],
    excludes: [
      "agent-skills",
      "WebMCP",
      "API catalog",
      "server-card",
      ".well-known",
      "OAuth",
      "OIDC",
      "protected resource metadata",
    ],
  },
];

const staticChecks = [
  "dist/.well-known/mcp/server-card.json",
  "dist/.well-known/agent-skills/index.json",
  "dist/.well-known/agent-skills/search-packages/SKILL.md",
  "dist/.well-known/agent-skills/compare-packages/SKILL.md",
  "dist/.well-known/agent-skills/get-package-stats/SKILL.md",
  "dist/.well-known/agent-skills/get-trending/SKILL.md",
  "dist/.well-known/agent-skills/get-package-details/SKILL.md",
  "dist/.well-known/api-catalog",
];

for (const check of checks) {
  const path = join(dist, check.path);
  assert.equal(existsSync(path), true, `${path} does not exist`);
  const content = readFileSync(path, "utf8");
  assert.doesNotMatch(content, /<!doctype html/i, `${path} contains an HTML document shell`);
  assert.doesNotMatch(content, /<html[\s>]/i, `${path} contains an HTML root`);
  for (const expected of check.includes) {
    assert.equal(content.includes(expected), true, `${path} is missing ${expected}`);
  }
  for (const unexpected of check.excludes ?? []) {
    assert.equal(content.includes(unexpected), false, `${path} includes ${unexpected}`);
  }
}

for (const path of staticChecks) {
  assert.equal(existsSync(path), true, `${path} does not exist`);
}

for (const path of staticChecks) {
  assert.equal(existsSync(path), true, `${path} does not exist`);
}
