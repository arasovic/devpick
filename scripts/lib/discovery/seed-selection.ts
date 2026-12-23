import { parseNamesArgument } from "../cli-args";

export function selectSeedPackageNames(allPackageNames: string[], args: string[]): string[] {
  const namesArgument = parseNamesArgument(args);
  if (!namesArgument) return allPackageNames;

  const requestedNames = Array.from(new Set(namesArgument));
  if (requestedNames.length === 0) throw new Error("--names must include at least one package");

  const availableNames = new Set(allPackageNames);
  const unknownNames = requestedNames.filter((name) => !availableNames.has(name));
  if (unknownNames.length > 0) {
    throw new Error(`Unknown seed packages: ${unknownNames.join(", ")}`);
  }

  return requestedNames;
}

interface SeedCategory {
  slug: string;
  packages: string[];
}

export function buildSeedLinkRows(
  categories: SeedCategory[],
  selectedPackageNames: string[]
): Array<{ package_name: string; category_slug: string }> {
  const selectedPackageSet = new Set(selectedPackageNames);
  return categories.flatMap((category) =>
    category.packages
      .filter((packageName) => selectedPackageSet.has(packageName))
      .map((packageName) => ({
        package_name: packageName,
        category_slug: category.slug,
      }))
  );
}
