import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  isStubBundle,
  needsLocalMeasurement,
  needsRemoteMeasurement,
  orderForRemoteMeasurement,
  rejectStubBundle,
  shouldCacheInstallFailure,
} from "../lib/collect/bundle-local-targets";
import { runProviderFallback } from "../lib/collect/provider-fallback";

const failCutoff = new Date("2026-10-29T00:00:00Z");
const recent = new Date("2026-10-31T00:00:00Z");
const old = new Date("2026-10-20T00:00:00Z");

const unpacked = 100_000;
assert.equal(needsLocalMeasurement(undefined, "1.0.0", unpacked, failCutoff, false), true);

const measured = {
  version: "1.0.0",
  source: "local-esbuild",
  fetchedAt: recent,
  minSizeBytes: 12_000,
};
assert.equal(needsLocalMeasurement(measured, "1.0.0", unpacked, failCutoff, false), false);
assert.equal(needsLocalMeasurement(measured, "1.1.0", unpacked, failCutoff, false), true);
assert.equal(needsLocalMeasurement(measured, "1.0.0", unpacked, failCutoff, true), true);

const recentFailure = {
  version: "8.0.0-rc.29",
  source: "local-esbuild-failed",
  fetchedAt: recent,
  minSizeBytes: null,
};
assert.equal(
  needsLocalMeasurement(recentFailure, "8.0.0-rc.29", unpacked, failCutoff, false),
  false,
  "a recent failure for the same version stays cached"
);
assert.equal(
  needsLocalMeasurement(recentFailure, "8.0.0-rc.30", unpacked, failCutoff, false),
  true,
  "a new version must be retried even while an older version's failure is cached"
);

const oldFailure = { ...recentFailure, fetchedAt: old };
assert.equal(needsLocalMeasurement(oldFailure, "8.0.0-rc.29", unpacked, failCutoff, false), true);

const storedStub = { version: "1.0.4", source: "bundlejs", fetchedAt: recent, minSizeBytes: 124 };
const healedStub = { ...storedStub, source: "local-install", minSizeBytes: null };
assert.equal(
  needsLocalMeasurement(storedStub, "1.0.4", 6_970_000, failCutoff, false),
  true,
  "a stored stub bundle is re-measured even when the version is unchanged"
);
assert.equal(
  needsLocalMeasurement(healedStub, "1.0.4", 6_970_000, failCutoff, false),
  false,
  "a healed row without a min size stays put"
);
assert.equal(
  needsLocalMeasurement(storedStub, "1.0.4", null, failCutoff, false),
  false,
  "a missing unpacked size cannot judge a stub"
);

assert.equal(shouldCacheInstallFailure(undefined, unpacked), true);
assert.equal(
  shouldCacheInstallFailure(oldFailure, unpacked),
  true,
  "an expired failure is refreshed so the 7-day backoff restarts"
);
assert.equal(
  shouldCacheInstallFailure(measured, unpacked),
  false,
  "measured data is never overwritten"
);
assert.equal(
  shouldCacheInstallFailure(storedStub, 6_970_000),
  true,
  "a stored stub bundle is replaced by the failure"
);
assert.equal(shouldCacheInstallFailure(storedStub, null), false);

assert.equal(needsRemoteMeasurement(undefined, "1.0.0", failCutoff), true);
assert.equal(needsRemoteMeasurement(measured, "1.0.0", failCutoff), false);
assert.equal(needsRemoteMeasurement(measured, "1.1.0", failCutoff), true);
assert.equal(
  needsRemoteMeasurement(recentFailure, "8.0.0-rc.29", failCutoff),
  false,
  "a recent local failure is not retried remotely every night"
);
assert.equal(
  needsRemoteMeasurement(oldFailure, "8.0.0-rc.29", failCutoff),
  true,
  "a failed local measurement must not stop the remote providers from retrying"
);

const remoteCollector = readFileSync("scripts/collect-bundle-data.ts", "utf8");
assert.match(
  remoteCollector,
  /if \(!needsRemoteMeasurement\(existing, pkg\.latestVersion, failCutoff\)\) \{/
);
assert.match(
  remoteCollector,
  /for \(const pkg of orderForRemoteMeasurement\(allPackages, bundleStatByPackage\)\) \{/
);
assert.match(remoteCollector, /emitWarningAnnotation\(\s*`Bundle stats write failed: /);
assert.match(
  remoteCollector,
  /async \(\) => rejectStubBundle\(await tryBundlejs\(pkg\.name\), pkg\.unpackedSize\),/
);
assert.match(
  remoteCollector,
  /return rejectStubBundle\(\s*await tryBundlephobia\(pkg\.name, pkg\.latestVersion\),\s*pkg\.unpackedSize\s*\);/
);
const localCollector = readFileSync("scripts/collect-bundle-local.ts", "utf8");
assert.match(
  localCollector,
  /✗ DB write`, err\);\n\s+emitWarningAnnotation\(\s*`Bundle stats write failed: /
);
assert.match(
  localCollector,
  /emitWarningAnnotation\(`Local bundle measurement skipped: [^\n]*\n\s+if \(!shouldCacheInstallFailure\(pkg\.stat, pkg\.unpackedSize\)\) \{\n\s+failed\+\+;\n\s+continue;\n\s+\}\n\s+\}\n\s+const result = measured \?\? FAILED_RESULT;/,
  "an install failure is cached as a 7-day failure unless it would overwrite measured data"
);
assert.match(localCollector, /await npmInstall\(pkg\.name, pkg\.latestVersion, dir\);\n/);
assert.match(
  localCollector,
  /needsLocalMeasurement\(pkg\.stat, pkg\.latestVersion, pkg\.unpackedSize, failCutoff, isForce\)/
);
assert.match(localCollector, /platform: "node",\n\s+format: "esm",\n/);
assert.match(
  localCollector,
  /if \(browserResult && !isStubBundle\(browserResult\.minBytes, pkg\.unpackedSize\)\) \{/
);
assert.match(
  localCollector,
  /const nodeResult = browserResult \? null : await tryEsbuildNode\(entry, dir\);\n\s+if \(nodeResult && !isStubBundle\(nodeResult\.minBytes, pkg\.unpackedSize\)\) \{/
);

const stats = new Map([
  [1, { version: "1.0.0", source: "local-esbuild-failed", fetchedAt: recent, minSizeBytes: null }],
  [2, { version: "2.0.0", source: "bundlejs", fetchedAt: recent, minSizeBytes: 9_000 }],
]);
assert.deepEqual(
  orderForRemoteMeasurement([{ id: 1 }, { id: 2 }, { id: 3 }], stats).map((pkg) => pkg.id),
  [2, 3, 1],
  "local failures are retried after every other package so they cannot starve the time budget"
);

const stubs = [
  { name: "bulma", minSizeBytes: 124, unpackedSize: 6_970_000 },
  { name: "oxlint", minSizeBytes: 50, unpackedSize: 2_450_000 },
  { name: "cypress", minSizeBytes: 247, unpackedSize: 3_960_000 },
  { name: "@heroicons/react", minSizeBytes: 321, unpackedSize: 3_690_000 },
  { name: "@atlaskit/pragmatic-drag-and-drop", minSizeBytes: 31, unpackedSize: 488_000 },
  { name: "empty entry", minSizeBytes: 0, unpackedSize: 10_000 },
];
for (const { name, minSizeBytes, unpackedSize } of stubs) {
  assert.equal(isStubBundle(minSizeBytes, unpackedSize), true, `${name} is a stub bundle`);
}
assert.equal(isStubBundle(474, 23_400), false, "@linaria/core is a real tiny library");
assert.equal(isStubBundle(124, null), false, "a missing unpacked size cannot judge a stub");
assert.equal(isStubBundle(null, 6_970_000), false, "a missing min size cannot judge a stub");

const bulmaResult = { minSizeBytes: 124, source: "bundlejs" };
const realResult = { minSizeBytes: 474, source: "bundlephobia" };
const noMinResult = { minSizeBytes: null, source: "bundlejs" };
const bulmaFallbackResult = { minSizeBytes: 250_000, source: "bundlephobia" };
assert.equal(rejectStubBundle(bulmaResult, 6_970_000), null);
assert.equal(rejectStubBundle(realResult, 23_400), realResult);
assert.equal(rejectStubBundle(noMinResult, 6_970_000), noMinResult);
assert.equal(rejectStubBundle(null, 6_970_000), null);

const noProviderError = () => assert.fail("no provider should throw");
assert.equal(
  await runProviderFallback(
    async () => rejectStubBundle(bulmaResult, 6_970_000),
    async () => rejectStubBundle(bulmaFallbackResult, 6_970_000),
    noProviderError
  ),
  bulmaFallbackResult,
  "a stub from the primary provider falls back to the secondary provider"
);
