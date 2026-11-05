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
