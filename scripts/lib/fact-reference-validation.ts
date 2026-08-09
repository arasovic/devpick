export type FactContentKind = "comparison" | "package" | "category";

export function requiredPackageForPath(
  kind: FactContentKind,
  path: string,
  packageKeys: string[]
): string | null {
  if (kind !== "comparison" || path === "verdict") return null;
  const side = /^criteria\..+\.(a|b)$/u.exec(path)?.[1];
  if (!side) return null;
  return side === "a" ? packageKeys[0]! : packageKeys[1]!;
}

export function factReferenceOwnershipViolations(input: {
  factIds: string[];
  path: string;
  kind: FactContentKind;
  packageKeys: string[];
  factPackageByName: Map<string, string>;
}): string[] {
  const requiredPackage = requiredPackageForPath(input.kind, input.path, input.packageKeys);
  const allowedPackages =
    input.kind === "package" ? new Set([input.packageKeys[0]]) : new Set(input.packageKeys);
  const violations: string[] = [];
  for (const factId of input.factIds) {
    const packageName = input.factPackageByName.get(factId);
    if (!packageName) {
      violations.push(`Unknown fact identifier ${factId} in path ${input.path}`);
    } else if (!allowedPackages.has(packageName)) {
      violations.push(
        `Fact ${factId} belongs to ${packageName}, which is not a participant in this ${input.kind} content`
      );
    } else if (requiredPackage && packageName !== requiredPackage) {
      violations.push(
        `Fact ${factId} belongs to ${packageName}, but path ${input.path} requires facts from ${requiredPackage}`
      );
    }
  }
  return violations;
}
