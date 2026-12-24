import { statSync } from "fs";
import { isAbsolute, resolve, sep } from "path";

type Env = Record<string, string | undefined>;

const packagePart = "[a-z0-9][a-z0-9._~-]*";
const packageNamePattern = new RegExp(`^(?:@${packagePart}/${packagePart}|${packagePart})$`);
const exactVersionPattern = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

export function assertBundleNpmVersion(version: string): void {
  const [major, minor] = version.trim().split(".").map(Number);
  if (!(major > 11 || (major === 11 && minor >= 15))) {
    throw new Error(
      `npm ${version.trim()} ignores --allow-git and --allow-remote; npm >= 11.15.0 is required`
    );
  }
}

export function getBundleInstallArgs(name: string, version: string | null): string[] {
  if (!packageNamePattern.test(name)) {
    throw new Error(`Invalid npm package name: ${name}`);
  }
  if (!version || !exactVersionPattern.test(version)) {
    throw new Error(`Invalid npm package version for ${name}: ${version}`);
  }

  return [
    "install",
    `${name}@${version}`,
    "--ignore-scripts",
    "--allow-git=none",
    "--allow-remote=none",
    "--no-audit",
    "--no-fund",
    "--no-package-lock",
    "--omit=dev",
  ];
}

export function getBundleInstallEnv(env: Env = process.env): Env {
  const { DATABASE_URL: _databaseUrl, ...safeEnv } = env;
  return {
    ...safeEnv,
    npm_config_ignore_scripts: "true",
    npm_config_audit: "false",
    npm_config_fund: "false",
    npm_config_package_lock: "false",
    npm_config_foreground_scripts: "false",
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function pickExportTarget(value: unknown): string | null {
  if (typeof value === "string") return value;

  if (Array.isArray(value)) {
    for (const item of value) {
      const target = pickExportTarget(item);
      if (target) return target;
    }
    return null;
  }

  const record = asRecord(value);
  if (!record) return null;

  for (const key of ["browser", "import", "module", "default", "require", "node"]) {
    const target = pickExportTarget(record[key]);
    if (target) return target;
  }

  return null;
}

function resolveSafePackagePath(packageRoot: string, target: string): string | null {
  if (!target || target.includes("\0") || target.includes("://") || isAbsolute(target)) {
    return null;
  }

  const root = resolve(packageRoot);
  const path = resolve(root, target.startsWith(".") ? target : `./${target}`);
  if (path === root) return null;
  return path.startsWith(`${root}${sep}`) ? path : null;
}

export function isFile(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
}

export function resolvePackageEntryPath(
  pkgJson: unknown,
  packageRoot: string,
  fileExists: (path: string) => boolean
): string | null {
  const record = asRecord(pkgJson);
  if (!record) return null;

  const exportsRecord = asRecord(record.exports);
  const isSubpathMap =
    exportsRecord !== null && Object.keys(exportsRecord).some((key) => key.startsWith("."));
  const rootExport = isSubpathMap ? exportsRecord["."] : record.exports;
  const main = typeof record.main === "string" ? record.main : null;
  const candidates = [
    pickExportTarget(rootExport),
    typeof record.module === "string" ? record.module : null,
    main,
    main && `${main}.js`,
    main && `${main}/index.js`,
    "index.js",
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    const path = resolveSafePackagePath(packageRoot, candidate);
    if (!path) return null;
    if (path && fileExists(path)) return path;
  }

  return null;
}
