import { comparisonSlugPart } from "../../../src/lib/comparison-slug";

export { makeComparisonSlug } from "../../../src/lib/comparison-slug";

export function packageRouteSlug(name: string): string {
  return name;
}

export function sortPackageNamesForComparison(
  packageA: string,
  packageB: string
): [string, string] {
  return comparisonSlugPart(packageB) < comparisonSlugPart(packageA)
    ? [packageB, packageA]
    : [packageA, packageB];
}
