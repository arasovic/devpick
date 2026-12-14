import type { PackageWithStats } from "./types";

export type PackageStatus = "active" | "stale" | "deprecated";

interface StatusInput {
  deprecated: string | null | undefined;
  archived: boolean | null | undefined;
  lastPublished: Date | string | null | undefined;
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

export function getPackageStatusFromStats(
  pkg: Pick<PackageWithStats, "deprecated" | "lastPublished" | "github">
): PackageStatus {
  return getPackageStatus({
    deprecated: pkg.deprecated,
    archived: pkg.github?.archived,
    lastPublished: pkg.lastPublished,
  });
}
