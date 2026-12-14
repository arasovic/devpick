export function comparisonSlugPart(name: string): string {
  return name.replace(/^@/, "").replace(/\//g, "-");
}

export function makeComparisonSlug(packageA: string, packageB: string): string {
  const [a, b] = [comparisonSlugPart(packageA), comparisonSlugPart(packageB)].sort();
  return `${a}-vs-${b}`;
}
