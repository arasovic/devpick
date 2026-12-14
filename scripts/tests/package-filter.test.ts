import assert from "node:assert/strict";
import { filterCandidate, formatFilterReason } from "../lib/package-filter";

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

assert.equal(
  filterCandidate("left-padder", "String padding", existing, 1_000_000, 4),
  "low_star_ratio"
);
assert.equal(filterCandidate("left-padder", "String padding", existing, 1_000_000, 5), null);
assert.equal(filterCandidate("left-padder", "String padding", existing, 99_999, 0), null);
assert.equal(filterCandidate("left-padder", "String padding", existing, 1_000_000, null), null);
assert.equal(filterCandidate("left-padder", "String padding", existing, 1_000_000), null);

assert.equal(formatFilterReason("vendor_scope"), "vendor/platform SDK scope");
assert.equal(formatFilterReason(null), "unknown");
