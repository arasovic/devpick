export function packageRouteSlug(name: string): string {
  return name;
}

export function comparisonSlugPart(name: string): string {
  return name.replace(/^@/, "").replace(/\//g, "-");
}

export function makeComparisonSlug(packageA: string, packageB: string): string {
  const [a, b] = [comparisonSlugPart(packageA), comparisonSlugPart(packageB)].sort();
  return `${a}-vs-${b}`;
}

export function sortPackageNamesForComparison(
  packageA: string,
  packageB: string
): [string, string] {
  return [packageA, packageB].sort((a, b) =>
    comparisonSlugPart(a).localeCompare(comparisonSlugPart(b))
  ) as [string, string];
}
