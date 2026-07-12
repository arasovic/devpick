export type PackageStatus = "active" | "stale" | "deprecated";

interface StatusInput {
  deprecated?: string | null;
  archived?: boolean | null;
  lastPublished?: Date | string | null;
}

const TWELVE_MONTHS_MS = 365 * 24 * 60 * 60 * 1000;

export function getPackageStatus(pkg: StatusInput, now: Date = new Date()): PackageStatus {
  if (pkg.deprecated || pkg.archived) return "deprecated";

  if (pkg.lastPublished) {
    const last =
      pkg.lastPublished instanceof Date ? pkg.lastPublished : new Date(pkg.lastPublished);
    if (!isNaN(last.getTime()) && now.getTime() - last.getTime() > TWELVE_MONTHS_MS) {
      return "stale";
    }
  }

  return "active";
}
