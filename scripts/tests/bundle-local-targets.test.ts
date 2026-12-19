import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  isStubBundle,
  needsLocalMeasurement,
  needsRemoteMeasurement,
  orderForRemoteMeasurement,
  rejectStubBundle,
  shouldCacheInstallFailure,
} from "../lib/bundle-local-targets";
import { runProviderFallback } from "../lib/provider-fallback";

const failCutoff = new Date("2026-10-29T00:00:00Z");
const recent = new Date("2026-10-31T00:00:00Z");
const old = new Date("2026-10-20T00:00:00Z");

assert.equal(needsLocalMeasurement(undefined, "1.0.0", failCutoff, false), true);

const measured = { version: "1.0.0", source: "local-esbuild", fetchedAt: recent };
assert.equal(needsLocalMeasurement(measured, "1.0.0", failCutoff, false), false);
assert.equal(needsLocalMeasurement(measured, "1.1.0", failCutoff, false), true);
assert.equal(needsLocalMeasurement(measured, "1.0.0", failCutoff, true), true);

const recentFailure = { version: "8.0.0-rc.29", source: "local-esbuild-failed", fetchedAt: recent };
assert.equal(
  needsLocalMeasurement(recentFailure, "8.0.0-rc.29", failCutoff, false),
  false,
  "a recent failure for the same version stays cached"
);
assert.equal(
  needsLocalMeasurement(recentFailure, "8.0.0-rc.30", failCutoff, false),
  true,
  "a new version must be retried even while an older version's failure is cached"
);

const oldFailure = { version: "8.0.0-rc.29", source: "local-esbuild-failed", fetchedAt: old };
assert.equal(needsLocalMeasurement(oldFailure, "8.0.0-rc.29", failCutoff, false), true);

assert.equal(shouldCacheInstallFailure(undefined), true);
assert.equal(
  shouldCacheInstallFailure(oldFailure),
  true,
  "an expired failure is refreshed so the 7-day backoff restarts"
);
assert.equal(shouldCacheInstallFailure(measured), false, "measured data is never overwritten");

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
const localCollector = readFileSync("scripts/collect-bundle-local.ts", "utf8");
assert.match(
  localCollector,
  /✗ DB write`, err\);\n\s+emitWarningAnnotation\(\s*`Bundle stats write failed: /
);
assert.match(
  localCollector,
  /emitWarningAnnotation\(`Local bundle measurement skipped: [^\n]*\n\s+if \(!shouldCacheInstallFailure\(pkg\.stat\)\) \{\n\s+failed\+\+;\n\s+continue;\n\s+\}\n\s+\}\n\s+const result = measured \?\? FAILED_RESULT;/,
  "an install failure is cached as a 7-day failure unless it would overwrite measured data"
);
assert.match(localCollector, /await npmInstall\(pkg\.name, pkg\.latestVersion, dir\);\n/);

const stats = new Map([
  [1, { version: "1.0.0", source: "local-esbuild-failed", fetchedAt: recent }],
  [2, { version: "2.0.0", source: "bundlejs", fetchedAt: recent }],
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
assert.equal(
  await runProviderFallback(
    async () => rejectStubBundle(bulmaResult, 6_970_000),
    async () => rejectStubBundle({ ...bulmaResult, source: "bundlephobia" }, 6_970_000),
    noProviderError
  ),
  null,
  "a stub from every provider stores nothing"
);
assert.equal(
  await runProviderFallback(
    async () => rejectStubBundle(noMinResult, 6_970_000),
    async () => assert.fail("a primary result without min size is kept"),
    noProviderError
  ),
  noMinResult
);
