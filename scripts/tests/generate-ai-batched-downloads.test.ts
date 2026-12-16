import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const support = readFileSync("scripts/lib/ai-generation-support.ts", "utf8");
const audit = readFileSync("scripts/audit-comparisons.ts", "utf8");
assert.match(support, /export async function getWeeklyDownloadMap/);
assert.match(support, /inArray\(dailyDownloads\.packageId, packageIds\)/);
assert.match(support, /\.groupBy\(dailyDownloads\.packageId\)/);
assert.doesNotMatch(support, /orderBy\(dailyDownloads\.packageId/);
for (const [file, source] of [
  ["scripts/lib/ai-generation-support.ts", support],
  ["scripts/audit-comparisons.ts", audit],
]) {
  assert.match(source, /day\}? > \(select max\(day\) from daily_downloads\) - 7/i, file);
  assert.doesNotMatch(source, /current_date/, file);
}

const legacyGenerator = readFileSync("scripts/lib/legacy-ai-content.ts", "utf8");
assert.match(legacyGenerator, /const weeklyDownloadsByPackage = await getWeeklyDownloadMap\(/);
assert.doesNotMatch(legacyGenerator, /getWeeklyDownloads\(/);
assert.doesNotMatch(legacyGenerator, /function getWeeklyDownloadMap/);
