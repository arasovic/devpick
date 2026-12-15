import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  needsLocalMeasurement,
  needsRemoteMeasurement,
  orderForRemoteMeasurement,
} from "../lib/bundle-local-targets";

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
  readFileSync("scripts/collect-bundle-local.ts", "utf8"),
  /✗ DB write`, err\);\n\s+emitWarningAnnotation\(\s*`Bundle stats write failed: /
);

const stats = new Map([
  [1, { version: "1.0.0", source: "local-esbuild-failed", fetchedAt: recent }],
  [2, { version: "2.0.0", source: "bundlejs", fetchedAt: recent }],
]);
assert.deepEqual(
  orderForRemoteMeasurement([{ id: 1 }, { id: 2 }, { id: 3 }], stats).map((pkg) => pkg.id),
  [2, 3, 1],
  "local failures are retried after every other package so they cannot starve the time budget"
);
