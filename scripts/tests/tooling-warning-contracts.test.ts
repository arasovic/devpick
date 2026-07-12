import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const feedbackWidget = readFileSync("src/components/FeedbackWidget.tsx", "utf8");
const webMcpProvider = readFileSync("src/components/WebMCPProvider.astro", "utf8");
const comparisonMarkdown = readFileSync("src/lib/markdown/comparison.ts", "utf8");
const prettierIgnore = readFileSync(".prettierignore", "utf8");
const rootPackage = JSON.parse(readFileSync("package.json", "utf8"));
const workerPackage = JSON.parse(readFileSync("workers/mcp/package.json", "utf8"));

assert.match(feedbackWidget, /React\.SubmitEvent<HTMLFormElement>/);
assert.doesNotMatch(feedbackWidget, /React\.FormEvent<HTMLFormElement>/);
assert.match(webMcpProvider, /async function postMcp\(method, params\)/);
assert.match(webMcpProvider, /var response = await fetch\(endpoint/);
assert.match(webMcpProvider, /return parseMcpResponse\(await response\.text\(\)\)/);
assert.doesNotMatch(comparisonMarkdown, /import \{[^}]*\bunknown\b[^}]*\} from "\.\/hub"/);
assert.equal(rootPackage.devDependencies.wrangler, workerPackage.devDependencies.wrangler);
assert.equal(rootPackage.devDependencies.wrangler, "4.107.0");
assert.equal(
  rootPackage.devDependencies["@cloudflare/workers-types"],
  workerPackage.devDependencies["@cloudflare/workers-types"]
);
assert.equal(rootPackage.devDependencies["@cloudflare/workers-types"], "4.20260701.1");
assert.equal(rootPackage.devDependencies.prettier, "3.8.1");
assert.equal(rootPackage.pnpm.overrides["@ungap/structured-clone"], "1.3.3");
assert.equal(
  rootPackage.scripts["dev:pages"],
  "CLOUDFLARE_CF_FETCH_ENABLED=false wrangler pages dev dist --compatibility-date=2026-02-08 --install-skills=false --persist-to=.wrangler/state-pages"
);

for (const ignoredPath of [
  ".env.example",
  "pnpm-lock.yaml",
  "data/blocklist.json",
  "data/seed-packages.json",
  "drizzle/migrations/meta/",
  "public/.well-known/agent-skills/",
]) {
  assert.match(prettierIgnore, new RegExp(`^${ignoredPath.replaceAll(".", "\\.")}$`, "m"));
}
