import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  getBundleInstallArgs,
  getBundleInstallEnv,
  isFile,
  resolvePackageEntryPath,
} from "../lib/bundle-local-hardening";

const packageRoot = join(process.cwd(), "node_modules", "example");
const existingPaths = new Set([
  join(packageRoot, "dist", "index.js"),
  join(packageRoot, "esm", "index.js"),
  join(packageRoot, "index.js"),
]);
const fileExists = (path: string) => existingPaths.has(path);

assert.deepEqual(getBundleInstallArgs("socket.io"), [
  "install",
  "socket.io",
  "--ignore-scripts",
  "--no-audit",
  "--no-fund",
  "--no-package-lock",
  "--omit=dev",
]);

assert.equal(getBundleInstallArgs("@scope/pkg")[1], "@scope/pkg");
assert.throws(() => getBundleInstallArgs("-bad"), /Invalid npm package name/);
assert.throws(() => getBundleInstallArgs("pkg --ignore-scripts=false"), /Invalid npm package name/);

const installEnv = getBundleInstallEnv({
  PATH: "/usr/bin",
  npm_config_ignore_scripts: "false",
});

assert.equal(installEnv.PATH, "/usr/bin");
assert.equal(installEnv.npm_config_ignore_scripts, "true");
assert.equal(installEnv.npm_config_audit, "false");
assert.equal(installEnv.npm_config_fund, "false");
assert.equal(installEnv.npm_config_package_lock, "false");
assert.equal(installEnv.npm_config_foreground_scripts, "false");

assert.equal(
  resolvePackageEntryPath({ main: "dist/index.js" }, packageRoot, fileExists),
  join(packageRoot, "dist", "index.js")
);

assert.equal(
  resolvePackageEntryPath(
    { exports: { ".": { import: { default: "./esm/index.js" } } } },
    packageRoot,
    fileExists
  ),
  join(packageRoot, "esm", "index.js")
);

assert.equal(
  resolvePackageEntryPath({ exports: { ".": "../escape.js" } }, packageRoot, () => true),
  null
);
assert.equal(
  resolvePackageEntryPath({ module: "/etc/passwd" }, packageRoot, () => true),
  null
);
assert.equal(
  resolvePackageEntryPath({ main: "missing.js" }, packageRoot, fileExists),
  join(packageRoot, "index.js")
);
assert.equal(resolvePackageEntryPath({}, packageRoot, fileExists), join(packageRoot, "index.js"));
assert.equal(
  resolvePackageEntryPath(
    { exports: { import: "./esm/index.js", require: "./dist/index.js" } },
    packageRoot,
    fileExists
  ),
  join(packageRoot, "esm", "index.js"),
  "conditional exports without subpath keys are the root export"
);
assert.equal(
  resolvePackageEntryPath({ main: "dist/index" }, packageRoot, fileExists),
  join(packageRoot, "dist", "index.js")
);
assert.equal(
  resolvePackageEntryPath({ main: "dist" }, packageRoot, fileExists),
  join(packageRoot, "dist", "index.js")
);

const realPackageRoot = mkdtempSync(join(tmpdir(), "devpick-entry-"));
try {
  mkdirSync(join(realPackageRoot, "dist"));
  writeFileSync(join(realPackageRoot, "dist", "index.js"), "");
  assert.equal(
    resolvePackageEntryPath({ main: "dist" }, realPackageRoot, isFile),
    join(realPackageRoot, "dist", "index.js"),
    "a directory main resolves to its index.js, not to the directory"
  );
} finally {
  rmSync(realPackageRoot, { recursive: true, force: true });
}
