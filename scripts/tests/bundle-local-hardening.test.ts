import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  assertBundleNpmVersion,
  getBundleInstallArgs,
  getBundleInstallEnv,
  isFile,
  resolvePackageEntryPath,
} from "../lib/collect/bundle-local-hardening";

const packageRoot = join(process.cwd(), "node_modules", "example");
const existingPaths = new Set([
  join(packageRoot, "dist", "index.js"),
  join(packageRoot, "esm", "index.js"),
  join(packageRoot, "index.js"),
]);
const fileExists = (path: string) => existingPaths.has(path);

assert.deepEqual(getBundleInstallArgs("socket.io", "4.8.1"), [
  "install",
  "socket.io@4.8.1",
  "--ignore-scripts",
  "--allow-git=none",
  "--allow-remote=none",
  "--no-audit",
  "--no-fund",
  "--no-package-lock",
  "--omit=dev",
]);

assert.equal(getBundleInstallArgs("@scope/pkg", "8.0.0-rc.29")[1], "@scope/pkg@8.0.0-rc.29");
assert.throws(() => getBundleInstallArgs("-bad", "1.0.0"), /Invalid npm package name/);
assert.throws(
  () => getBundleInstallArgs("pkg --ignore-scripts=false", "1.0.0"),
  /Invalid npm package name/
);
for (const version of [null, "", "latest", "^1.0.0", "github:owner/repo", "1.0.0 --foo"]) {
  assert.throws(() => getBundleInstallArgs("pkg", version), /Invalid npm package version/);
}

for (const version of ["11.15.0", "11.21.3\n", "12.0.0"]) {
  assert.doesNotThrow(() => assertBundleNpmVersion(version), version);
}
for (const version of ["10.9.8", "11.9.0", "11.14.0", "garbage"]) {
  assert.throws(() => assertBundleNpmVersion(version), /npm >= 11\.15\.0 is required/, version);
}

const installEnv = getBundleInstallEnv({
  PATH: "/usr/bin",
  DATABASE_URL: "postgres://user:pass@db.invalid/devpick",
  npm_config_ignore_scripts: "false",
});

assert.equal(installEnv.PATH, "/usr/bin");
assert.ok(!("DATABASE_URL" in installEnv), "npm install must not receive DATABASE_URL");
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
