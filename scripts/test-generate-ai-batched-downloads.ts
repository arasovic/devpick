import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("scripts/generate-ai-content.ts", "utf8");

assert.match(source, /function getWeeklyDownloadMap/);
assert.match(source, /where\(inArray\(dailyDownloads\.packageId, packageIds\)\)/);
assert.doesNotMatch(source, /weeklyDownloads: await getWeeklyDownloads\(p\.id\)/);
assert.match(source, /const weeklyDownloadsByPackage = await getWeeklyDownloadMap/);
