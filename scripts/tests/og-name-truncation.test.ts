import assert from "node:assert/strict";
import { isValidElement, type ReactNode } from "react";
import { formatBytes, formatNumber } from "../../src/lib/format";
import { comparisonOg, truncateOgPackageName } from "../../src/lib/og-templates";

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

type BandProps = { name: string; isWinner: (label: string) => boolean };

function findBands(node: ReactNode): BandProps[] {
  if (Array.isArray(node)) return node.flatMap(findBands);
  if (!isValidElement<{ children?: ReactNode }>(node)) return [];
  const props = node.props as Partial<BandProps> & { children?: ReactNode };
  const own = typeof props.isWinner === "function" ? [props as BandProps] : [];
  return [...own, ...findBands(props.children)];
}

const [bandA, bandB] = findBands(
  comparisonOg({
    pkgAName: "alpha",
    pkgBName: "beta",
    categoryName: "Testing",
    statsA: [
      { label: "Downloads/wk", value: "1.2M", raw: 1_200_000 },
      { label: "Gzip", value: "1.2 kB", raw: 1_200 },
      { label: "Stars", value: "5.0K", raw: 5_000 },
    ],
    statsB: [
      { label: "Downloads/wk", value: "900.0K", raw: 900_000 },
      { label: "Gzip", value: "900 B", raw: 900 },
      { label: "Stars", value: "5.0K", raw: 5_000 },
    ],
  })
);
assert.equal(bandA?.name, "alpha");
assert.equal(bandA.isWinner("Downloads/wk"), true);
assert.equal(bandB.isWinner("Downloads/wk"), false);
assert.equal(bandA.isWinner("Gzip"), false);
assert.equal(bandB.isWinner("Gzip"), true);
assert.equal(bandA.isWinner("Stars"), false);
assert.equal(bandB.isWinner("Stars"), false);

assert.equal(formatNumber(999_949), "999.9K");
assert.equal(formatNumber(999_950), "1.0M");
assert.equal(formatBytes(999_949), "999.9 kB");
assert.equal(formatBytes(999_950), "1.0 MB");
