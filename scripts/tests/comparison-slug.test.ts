import assert from "node:assert/strict";
import { makeComparisonSlug } from "../../src/lib/comparison-slug";
import { sortPackageNamesForComparison } from "../../workers/mcp/src/package-slug";

const cases: Array<[string, string, string]> = [
  ["zustand", "redux", "redux-vs-zustand"],
  ["swr", "@tanstack/react-query", "swr-vs-tanstack-react-query"],
  ["@reduxjs/toolkit", "redux", "redux-vs-reduxjs-toolkit"],
  ["lodash_get", "lodash-get", "lodash-get-vs-lodash_get"],
  ["date-fns", "dayjs", "date-fns-vs-dayjs"],
  ["socket.io", "socket-io-client", "socket-io-client-vs-socket.io"],
  ["ava", "cypress", "ava-vs-cypress"],
  ["got", "superagent", "got-vs-superagent"],
  ["jspdf", "pdfkit", "jspdf-vs-pdfkit"],
];

for (const [packageA, packageB, slug] of cases) {
  assert.equal(makeComparisonSlug(packageA, packageB), slug);
  assert.equal(makeComparisonSlug(packageB, packageA), slug);
  const [first, second] = sortPackageNamesForComparison(packageA, packageB);
  assert.equal(
    makeComparisonSlug(first, second),
    slug,
    `${packageA} and ${packageB} must keep code-point slug order`
  );
  assert.ok(
    slug.startsWith(first.replace(/^@/, "").replace(/\//g, "-")),
    `${first} must be the first package of ${slug}`
  );
}
