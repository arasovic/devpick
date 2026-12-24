import assert from "node:assert/strict";
import {
  filterCandidate,
  filterPackageDetails,
  filterSearchResult,
  hasLowStarRatio,
} from "../lib/discovery/package-filter";

const existing = new Set(["redux", "vite", "ws"]);

assert.equal(
  filterCandidate("@aws-sdk/client-s3", "AWS SDK for JavaScript S3 Client", existing),
  "vendor_scope"
);
assert.equal(filterCandidate("@awesome/tool", "A state library", existing), null);

assert.equal(
  filterCandidate("react-compat", "React compatibility layer", existing),
  "infra_suffix"
);
assert.equal(filterCandidate("@scope/foo-types", "Type definitions", existing), "infra_suffix");
assert.equal(filterCandidate("router-config", "A routing library for the web", existing), null);

assert.equal(
  filterCandidate("telemetry-kit", "Instrumentation for express servers", existing),
  "infra_description"
);
assert.equal(
  filterCandidate("fetchy", "Wrapper around fetch with a toolkit of helpers", existing),
  null
);

assert.equal(filterCandidate("redux-thunk", "Thunk middleware", existing), "sub_package");
assert.equal(filterCandidate("vite.cli", "CLI", existing), "sub_package");
assert.equal(filterCandidate("@redux/devtools", "Devtools", existing), "sub_package");
assert.equal(filterCandidate("ws-extra", "Short base names are ignored", existing), null);
assert.equal(filterCandidate("redux", "The package itself", existing), null);
assert.equal(filterCandidate("reduxish", "A prefix without a separator", existing), null);

assert.equal(hasLowStarRatio(1_000_000, 4), true);
assert.equal(hasLowStarRatio(1_000_000, 5), false);
assert.equal(hasLowStarRatio(99_999, 0), false);
assert.equal(hasLowStarRatio(1_000_000, null), false);

const known = {
  existingNames: existing,
  candidateNames: new Set(["seen", "banned"]),
  blockedNames: new Set(["banned", "spam"]),
};
const searchReason = (name: string, popularity = 0.3, quality = 0.3) =>
  filterSearchResult({ name, description: "String padding", popularity, quality }, known);

assert.equal(searchReason("left-padder"), null);
assert.equal(searchReason("@types/left-padder"), "types_package");
assert.equal(searchReason("redux", 0, 0), "already_exists");
assert.equal(searchReason("banned", 0, 0), "already_candidate");
assert.equal(searchReason("spam", 0, 0), "blocked");
assert.equal(searchReason("left-padder", 0.29, 0), "low_popularity");
assert.equal(searchReason("left-padder", 0.3, 0.29), "low_quality");
assert.equal(searchReason("@aws-sdk/client-s3"), "vendor_scope");

assert.equal(filterPackageDetails({ weeklyDownloads: 10_000 }), null);
assert.equal(filterPackageDetails({ weeklyDownloads: 9_999 }), "low_downloads");
assert.equal(filterPackageDetails({ deprecated: "use x", weeklyDownloads: 0 }), "deprecated");
