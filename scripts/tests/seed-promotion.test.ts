import assert from "node:assert/strict";
import {
  findInvalidCandidateApprovals,
  getSeedPromotionCategoryDeltas,
  validateSeedPromotion,
} from "../lib/seed-promotion";
import { buildSeedLinkRows, selectSeedPackageNames } from "../lib/seed-selection";
import { parseNamesFilter } from "../lib/cli-args";

const baseSeed = {
  categories: [
    { slug: "testing", name: "Testing", packages: ["vitest", "jest"] },
    { slug: "validation", name: "Validation", packages: ["zod"] },
  ],
};

assert.deepEqual(validateSeedPromotion(baseSeed, baseSeed), []);

assert.deepEqual(
  validateSeedPromotion(baseSeed, {
    categories: [
      { slug: "testing", name: "Testing", packages: ["jest", "playwright", "vitest"] },
      { slug: "validation", name: "Validation", packages: ["valibot", "zod"] },
    ],
  }),
  ["playwright", "valibot"]
);

assert.deepEqual(
  getSeedPromotionCategoryDeltas(baseSeed, {
    categories: [
      { slug: "testing", name: "Testing", packages: ["jest", "playwright", "vitest"] },
      { slug: "validation", name: "Validation", packages: ["valibot", "zod"] },
    ],
  }),
  [
    { slug: "testing", before: 2, addedPackages: ["playwright"], after: 3 },
    { slug: "validation", before: 1, addedPackages: ["valibot"], after: 2 },
  ]
);

assert.throws(
  () =>
    validateSeedPromotion(baseSeed, {
      categories: [
        {
          slug: "testing",
          name: "Testing",
          packages: ["ava", "chai", "jest", "mocha", "playwright", "vitest"],
        },
        { slug: "validation", name: "Validation", packages: ["zod"] },
      ],
    }),
  /at most 3 new packages/
);

assert.throws(
  () =>
    validateSeedPromotion(baseSeed, {
      categories: [
        { slug: "testing", name: "Testing", packages: ["vitest"] },
        { slug: "validation", name: "Validation", packages: ["zod"] },
      ],
    }),
  /must not remove/
);

assert.throws(
  () =>
    validateSeedPromotion(baseSeed, {
      categories: [
        { slug: "testing", name: "Renamed", packages: ["jest", "vitest"] },
        { slug: "validation", name: "Validation", packages: ["zod"] },
      ],
    }),
  /category metadata/
);

assert.throws(
  () =>
    validateSeedPromotion(baseSeed, {
      categories: [
        { slug: "testing", name: "Testing", packages: ["jest", "vitest", "bad package"] },
        { slug: "validation", name: "Validation", packages: ["zod"] },
      ],
    }),
  /Invalid npm package name/
);

assert.throws(
  () =>
    validateSeedPromotion(baseSeed, {
      categories: [
        { slug: "testing", name: "Testing", packages: ["jest", "vitest"], extra: true },
        { slug: "validation", name: "Validation", packages: ["zod"] },
      ],
    }),
  /Unrecognized key/
);

assert.throws(
  () =>
    validateSeedPromotion(baseSeed, {
      categories: [
        { slug: "testing", name: "Testing", packages: ["jest", "vitest", "zod"] },
        { slug: "validation", name: "Validation", packages: ["zod"] },
      ],
    }),
  /must not recategorize existing package zod/
);

assert.throws(
  () =>
    validateSeedPromotion(baseSeed, {
      categories: [
        {
          slug: "testing",
          name: "Testing",
          packages: Array.from({ length: 13 }, (_, index) => `package-${index}`),
        },
        { slug: "validation", name: "Validation", packages: ["zod"] },
      ],
    }),
  /12-package limit/
);

assert.deepEqual(
  findInvalidCandidateApprovals(
    ["approved-package", "pending-package", "missing-package"],
    [
      { name: "approved-package", status: "approved" },
      { name: "pending-package", status: "pending" },
    ]
  ),
  ["pending-package", "missing-package"]
);

assert.deepEqual(selectSeedPackageNames(["jest", "vitest", "zod"], []), ["jest", "vitest", "zod"]);
assert.deepEqual(
  selectSeedPackageNames(["jest", "vitest", "zod"], ["--", "--names=zod,jest,zod"]),
  ["zod", "jest"]
);
assert.throws(
  () => selectSeedPackageNames(["jest"], ["--names=unknown-package"]),
  /Unknown seed packages/
);
assert.throws(
  () => selectSeedPackageNames(["jest"], ["--names", "jest"]),
  /--names requires a value/
);
assert.equal(parseNamesFilter([]), null);
assert.deepEqual(parseNamesFilter(["--", "--names=zod, jest"]), new Set(["zod", "jest"]));
assert.throws(() => parseNamesFilter(["--names", "zod"]), /--names requires a value/);
assert.throws(() => parseNamesFilter(["--names="]), /at least one package/);

assert.deepEqual(buildSeedLinkRows(baseSeed.categories, ["jest", "zod"]), [
  { package_name: "jest", category_slug: "testing" },
  { package_name: "zod", category_slug: "validation" },
]);
