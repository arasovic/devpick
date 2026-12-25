import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getPackageStatusFromStats } from "../../src/lib/status";

const packagePage = readFileSync("src/pages/pkg/[...name].astro", "utf8");
const searchBar = readFileSync("src/components/SearchBar.tsx", "utf8");
const searchCommand = readFileSync("src/components/SearchCommand.tsx", "utf8");
const weeklyBackup = readFileSync(".github/workflows/weekly-backup.yml", "utf8");
const weeklyDiscovery = readFileSync(".github/workflows/weekly-discovery.yml", "utf8");
const nightlyUpdate = readFileSync(".github/workflows/nightly-update.yml", "utf8");
const discoverPackages = readFileSync("scripts/discover-packages.ts", "utf8");
const baseLayout = readFileSync("src/layouts/Base.astro", "utf8");
const aboutPage = readFileSync("src/pages/about.astro", "utf8");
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

assert.match(nightlyUpdate, /timeout-minutes: 45/);

assert.ok(discoverStep);
assert.match(discoverStep, /GITHUB_TOKEN: \$\{\{ github\.token \}\}/);

assert.match(discoverPackages, /GitHub token not set/);

assert.match(baseLayout, /media="\(prefers-color-scheme: light\)"/);
assert.match(baseLayout, /media="\(prefers-color-scheme: dark\)"/);

assert.match(baseLayout, /href="https:\/\/www\.patreon\.com\/c\/aras_\/shop"/);
assert.match(baseLayout, /data-support-source="footer"/);
assert.match(baseLayout, />Patreon Shop<\/a/);
assert.match(aboutPage, /href="https:\/\/www\.patreon\.com\/c\/aras_\/shop"/);
assert.match(aboutPage, /data-support-source="about"/);
assert.match(aboutPage, /One-time support via Patreon/);

const recentlyPublished = new Date();
const archived = {
  deprecated: null,
  lastPublished: recentlyPublished,
  github: { archived: true } as never,
};
assert.equal(getPackageStatusFromStats({ ...archived, name: "recoil" }), "deprecated");
assert.equal(getPackageStatusFromStats({ ...archived, name: "recoil", github: null }), "active");
assert.equal(getPackageStatusFromStats({ ...archived, name: "prosemirror-state" }), "active");
assert.equal(
  getPackageStatusFromStats({ ...archived, name: "prosemirror-state", deprecated: "use x" }),
  "deprecated"
);
