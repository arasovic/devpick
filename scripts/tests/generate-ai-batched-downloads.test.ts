import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const support = readFileSync("scripts/lib/ai-generation-support.ts", "utf8");
assert.match(support, /export async function getWeeklyDownloadMap/);
assert.match(support, /where\(inArray\(dailyDownloads\.packageId, packageIds\)\)/);

for (const file of ["scripts/lib/legacy-ai-content.ts", "scripts/generate-ai-content.ts"]) {
  const source = readFileSync(file, "utf8");
  assert.match(source, /const weeklyDownloadsByPackage = await getWeeklyDownloadMap\(/, file);
  assert.doesNotMatch(source, /getWeeklyDownloads\(/, file);
  assert.doesNotMatch(source, /function getWeeklyDownloadMap/, file);
}
