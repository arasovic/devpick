import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const packagePage = readFileSync("src/pages/pkg/[...name].astro", "utf8");
const searchBar = readFileSync("src/components/SearchBar.tsx", "utf8");
const searchCommand = readFileSync("src/components/SearchCommand.tsx", "utf8");
const weeklyBackup = readFileSync(".github/workflows/weekly-backup.yml", "utf8");
const weeklyDiscovery = readFileSync(".github/workflows/weekly-discovery.yml", "utf8");
const discoverPackages = readFileSync("scripts/discover-packages.ts", "utf8");
const baseLayout = readFileSync("src/layouts/Base.astro", "utf8");
const discoverStep = weeklyDiscovery.match(
  /- name: Discover packages[\s\S]*?(?=\n      - name: Evaluate candidates)/
)?.[0];

assert.match(packagePage, /getSafeExternalUrl/);
assert.match(packagePage, /safeRepositoryUrl/);
assert.match(packagePage, /safeHomepageUrl/);
assert.doesNotMatch(packagePage, /href=\{pkg\.repositoryUrl\}/);
assert.doesNotMatch(packagePage, /href=\{pkg\.homepage\}/);

assert.match(searchBar, /isSafeInternalPath/);
assert.match(searchCommand, /isSafeInternalPath/);
assert.match(searchBar, /if \(!isSafeInternalPath\(url\)\) return;/);
assert.match(searchCommand, /if \(!isSafeInternalPath\(url\)\) return;/);

assert.doesNotMatch(weeklyBackup, /cat response\.json/);
assert.match(weeklyBackup, /Backup upload verified/);

assert.ok(discoverStep);
assert.match(discoverStep, /GITHUB_TOKEN: \$\{\{ secrets\.GH_PAT_TOKEN \}\}/);

assert.match(discoverPackages, /GitHub token not set/);

assert.match(baseLayout, /media="\(prefers-color-scheme: light\)"/);
assert.match(baseLayout, /media="\(prefers-color-scheme: dark\)"/);
