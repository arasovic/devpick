import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const comparisonRow = readFileSync("src/components/primitives/ComparisonRow.astro", "utf8");
const packageRow = readFileSync("src/components/primitives/PackageRow.astro", "utf8");
const telemetryLine = readFileSync("src/components/primitives/TelemetryLine.astro", "utf8");
const comparisonPage = readFileSync("src/pages/[comparison].astro", "utf8");
const categoryPage = readFileSync("src/pages/best/[category].astro", "utf8");
const bestIndex = readFileSync("src/pages/best/index.astro", "utf8");
const packagePage = readFileSync("src/pages/pkg/[...name].astro", "utf8");
const homePage = readFileSync("src/pages/index.astro", "utf8");
const packagesPage = readFileSync("src/pages/packages.astro", "utf8");

assert.match(comparisonRow, /grid grid-cols-1 sm:grid-cols-\[1fr_auto\]/);
assert.match(comparisonRow, /text-\[14px\] break-words/);
assert.match(comparisonRow, /text-\[11px\] whitespace-nowrap/);

assert.match(packageRow, /grid grid-cols-\[1fr_auto\] sm:grid-cols-\[2fr_1fr_1fr_90px\]/);
assert.match(packageRow, /hidden sm:inline type-body/);
assert.equal(packageRow.match(/hidden sm:inline-block type-mono-strong/g)?.length, 2);
assert.match(packageRow, /<StatusBadge status=\{status\} popular=\{popular\} \/>/);

assert.match(telemetryLine, /grid-cols-\[80px_1fr\] sm:grid-cols-\[140px_1fr\]/);
assert.match(telemetryLine, /gap-3 sm:gap-4/);

assert.match(comparisonPage, /grid grid-cols-1 gap-6 lg:grid-cols-\[1fr_1px_1fr\]/);
assert.match(
  comparisonPage,
  /columns\.map\(\(\{ pkg, side, status \}, index\) => \(\s*<>\s*\{index > 0 && \(\s*<>\s*<div class="border-b border-rule dark:border-rule-dark lg:hidden" \/>\s*<div class="hidden lg:block bg-rule dark:bg-rule-dark" \/>\s*<\/>\s*\)\}\s*<div>\s*<div class="flex flex-wrap items-baseline gap-2 mb-3">\s*<a href=\{`\/pkg\/\$\{pkg\.name\}`\}/
);
assert.match(comparisonPage, /aria-label=\{`\$\{pkg\.name\} statistics`\}/);
assert.match(comparisonPage, /<dl class="sm:hidden border-y border-rule-strong dark:border-bone">/);
assert.match(comparisonPage, /<div class="hidden sm:block overflow-x-auto">/);

assert.match(categoryPage, /grid grid-cols-\[1fr_auto\] sm:grid-cols-\[2fr_1fr_1fr_90px\]/);
assert.equal(categoryPage.match(/hidden sm:inline-block type-mono-strong/g)?.length, 2);
assert.match(categoryPage, />\s*Status\s*<\/span>/);

assert.match(bestIndex, /grid grid-cols-\[1fr_auto\] sm:grid-cols-\[2fr_1fr_1fr_1fr\]/);
assert.match(bestIndex, /hidden sm:block type-mono-strong[^>]*>\s*\{cat\.comparisonCount\}/);
assert.match(
  bestIndex,
  /hidden sm:block type-mono-strong[^>]*>\s*\{formatNumber\(cat\.totalDownloads\)\}/
);

assert.match(packagePage, /mt-2 break-words/);

assert.match(homePage, /grid grid-cols-\[1fr_auto\] sm:grid-cols-\[2fr_1fr_90px\]/);
assert.match(homePage, /text-\[13\.5px\] break-words/);
assert.match(homePage, /hidden sm:inline-block type-mono-strong[^>]*text-amber text-right/);
assert.match(
  homePage,
  /<p class="type-mono text-\[12px\] opacity-65 mt-3">[\s\S]*?packageCount[\s\S]*?comparisonCount[\s\S]*?categoryCount[\s\S]*?<\/p>/
);

assert.match(packagesPage, /grid grid-cols-1 sm:grid-cols-\[1fr_auto\]/);
assert.match(packagesPage, /text-\[13\.5px\] break-words/);
assert.match(packagesPage, /text-\[11px\] text-mute dark:text-mute-dark whitespace-nowrap/);
