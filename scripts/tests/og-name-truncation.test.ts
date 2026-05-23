import assert from "node:assert/strict";
import { truncateOgPackageName } from "../../src/lib/og-templates";

assert.equal(truncateOgPackageName("react"), "react");
assert.equal(truncateOgPackageName("@testing-library/react"), "@testing-library/react");

assert.equal(
  truncateOgPackageName("@scope/extremely-long-package-name-for-og-layout"),
  "@scope/extremely-long-package-name-for…"
);

assert.equal(
  truncateOgPackageName("super-long-package-name-with-many-segments"),
  "super-long-package-name-with-many…"
);

assert.equal(truncateOgPackageName("x".repeat(80)), `${"x".repeat(39)}…`);
