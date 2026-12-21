export const FAIL_CACHE_DAYS = 7;

export type BundleStatSnapshot = {
  version: string | null;
  source: string | null;
  fetchedAt: Date | null;
  minSizeBytes: number | null;
};

export function needsLocalMeasurement(
  stat: BundleStatSnapshot | undefined,
  latestVersion: string | null,
  unpackedSize: number | null,
  failCutoff: Date,
  force: boolean
): boolean {
  if (!stat) return true;
  if (force) return true;
  if (latestVersion && stat.version !== latestVersion) return true;
  if (isStubBundle(stat.minSizeBytes, unpackedSize)) return true;
  if (stat.source === "local-esbuild-failed") {
    return stat.fetchedAt ? new Date(stat.fetchedAt) < failCutoff : true;
  }
  return false;
}

export function shouldCacheInstallFailure(
  stat: BundleStatSnapshot | undefined,
  unpackedSize: number | null
): boolean {
  return (
    !stat || stat.source === "local-esbuild-failed" || isStubBundle(stat.minSizeBytes, unpackedSize)
  );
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

export const STUB_UNPACKED_TO_MIN_RATIO = 5000;

export function isStubBundle(minSizeBytes: number | null, unpackedSize: number | null): boolean {
  if (minSizeBytes == null || unpackedSize == null) return false;
  return minSizeBytes < unpackedSize / STUB_UNPACKED_TO_MIN_RATIO;
}

export function rejectStubBundle<T extends { minSizeBytes: number | null }>(
  result: T | null,
  unpackedSize: number | null
): T | null {
  return result && isStubBundle(result.minSizeBytes, unpackedSize) ? null : result;
}
