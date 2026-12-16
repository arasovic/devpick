export const FAIL_CACHE_DAYS = 7;

export type BundleStatSnapshot = {
  version: string | null;
  source: string | null;
  fetchedAt: Date | null;
};

export function needsLocalMeasurement(
  stat: BundleStatSnapshot | undefined,
  latestVersion: string | null,
  failCutoff: Date,
  force: boolean
): boolean {
  if (!stat) return true;
  if (force) return true;
  if (latestVersion && stat.version !== latestVersion) return true;
  if (stat.source === "local-esbuild-failed") {
    return stat.fetchedAt ? new Date(stat.fetchedAt) < failCutoff : true;
  }
  return false;
}

export function shouldCacheInstallFailure(stat: BundleStatSnapshot | undefined): boolean {
  return !stat || stat.source === "local-esbuild-failed";
}

export function needsRemoteMeasurement(
  stat: BundleStatSnapshot | undefined,
  latestVersion: string | null,
  failCutoff: Date
): boolean {
  if (!stat || stat.version !== latestVersion) return true;
  if (stat.source !== "local-esbuild-failed") return false;
  return stat.fetchedAt ? new Date(stat.fetchedAt) < failCutoff : true;
}

export function orderForRemoteMeasurement<T extends { id: number }>(
  pkgs: T[],
  statByPackageId: ReadonlyMap<number | null, BundleStatSnapshot>
): T[] {
  const failedLocally = (pkg: T) => statByPackageId.get(pkg.id)?.source === "local-esbuild-failed";
  return [...pkgs.filter((pkg) => !failedLocally(pkg)), ...pkgs.filter(failedLocally)];
}
