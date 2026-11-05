import assert from "node:assert/strict";
import { needsLocalMeasurement } from "../lib/bundle-local-targets";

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
