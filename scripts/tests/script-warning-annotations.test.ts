import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const githubCollector = readFileSync("scripts/collect-github-data.ts", "utf8");
assert.match(
  githubCollector,
  /if \(res\.status !== 404\) \{\n\s+emitWarningAnnotation\(\s*`GitHub repository fetch failed: \$\{pkg\.name\} HTTP \$\{res\.status\}`/
);

for (const path of ["scripts/lib/legacy-ai-content.ts", "scripts/generate-ai-content.ts"]) {
  const generator = readFileSync(path, "utf8");
  assert.match(
    generator,
    /if \(errors > 0\)\s+emitWarningAnnotation\(\s*`AI generation failed: \$\{errors\} package summaries failed`/,
    path
  );
  assert.match(
    generator,
    /if \(errors > 0\)\s+emitWarningAnnotation\(\s*`AI generation failed: \$\{errors\} category overviews failed`/,
    path
  );
}
assert.match(
  readFileSync("scripts/lib/legacy-ai-content.ts", "utf8"),
  /if \(e instanceof BudgetExceededError\) \{\n\s+emitWarningAnnotation\(\s*`AI budget exhausted: /
);

const discovery = readFileSync("scripts/discover-packages.ts", "utf8");
assert.match(
  discovery,
  /if \(github\?\.outcome\) recordDiscoveryRequestOutcome\(githubStats, github\.outcome\);/
);
assert.match(
  discovery,
  /if \(shouldWarnAboutDiscoveryRequests\(githubStats\)\) \{[\s\S]*?emitWarningAnnotation\(warning\);/
);
assert.match(discovery, /formatDiscoveryRequestSummary\("GitHub stars", githubStats\)/);
assert.ok(
  discovery.indexOf("(below 10K threshold)") < discovery.indexOf("await fetchGithubStars(repoUrl)"),
  "GitHub stars are fetched only for candidates that pass the deprecation and download checks"
);

const approval = readFileSync("scripts/approve-packages.ts", "utf8");
assert.match(
  approval,
  /for \(const c of approved\) \{\n\s+if \(existingNames\.has\(c\.name\)\) \{\n\s+throw new Error\(\s*`\$\{c\.name\} is approved but already in data\/seed-packages\.json/
);

const evaluation = readFileSync("scripts/evaluate-candidates.ts", "utf8");
assert.match(
  evaluation,
  /if \(missingCandidates\.length > 0\) \{[\s\S]*?emitWarningAnnotation\(\s*`Evaluation returned no decision for/
);
