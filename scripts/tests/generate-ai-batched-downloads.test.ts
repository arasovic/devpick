import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const support = readFileSync("scripts/lib/ai/ai-generation-support.ts", "utf8");
const audit = readFileSync("scripts/audit-comparisons.ts", "utf8");
assert.match(support, /export async function getWeeklyDownloadMap/);
assert.match(support, /inArray\(dailyDownloads\.packageId, packageIds\)/);
assert.match(support, /\.groupBy\(dailyDownloads\.packageId\)/);
assert.doesNotMatch(support, /orderBy\(dailyDownloads\.packageId/);
for (const [file, source] of [
  ["scripts/lib/ai/ai-generation-support.ts", support],
  ["scripts/audit-comparisons.ts", audit],
]) {
  assert.match(source, /weeklyDownloadsWindow\)/, file);
  assert.doesNotMatch(source, /current_date/, file);
}

const contentGenerationSource = readFileSync("scripts/lib/ai/ai-content-generation.ts", "utf8");
assert.match(
  contentGenerationSource,
  /const weeklyDownloadsByPackage = await getWeeklyDownloadMap\(/
);
assert.doesNotMatch(contentGenerationSource, /getWeeklyDownloads\(/);
assert.doesNotMatch(contentGenerationSource, /function getWeeklyDownloadMap/);
