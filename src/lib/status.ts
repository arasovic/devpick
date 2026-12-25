import type { PackageWithStats } from "./types";

export type PackageStatus = "active" | "stale" | "deprecated";

interface StatusInput {
  name: string;
  deprecated: string | null | undefined;
  archived: boolean | null | undefined;
  lastPublished: Date | string | null | undefined;
}

const MOVED_OFF_GITHUB = new Set(["prosemirror-state"]);

const TWELVE_MONTHS_MS = 365 * 24 * 60 * 60 * 1000;

export function getPackageStatus(pkg: StatusInput, now: Date = new Date()): PackageStatus {
  if (pkg.deprecated || (pkg.archived && !MOVED_OFF_GITHUB.has(pkg.name))) return "deprecated";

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
  pkg: Pick<PackageWithStats, "name" | "deprecated" | "lastPublished" | "github">
): PackageStatus {
  return getPackageStatus({
    name: pkg.name,
    deprecated: pkg.deprecated,
    archived: pkg.github?.archived,
    lastPublished: pkg.lastPublished,
  });
}
