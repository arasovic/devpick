import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const tsxCli = createRequire(import.meta.url).resolve("tsx/cli");
const script = resolve("scripts/verify-catalog-pages.ts");
const names = Array.from({ length: 9 }, (_, i) => `package-${i}`).concat("@scope/chart.js");

function verifyWithout(missing: string[]) {
  const workspace = mkdtempSync(join(tmpdir(), "devpick-catalog-"));
  try {
    mkdirSync(join(workspace, "data"));
    mkdirSync(join(workspace, "dist/pkg/@scope"), { recursive: true });
    writeFileSync(
      join(workspace, "data/seed-packages.json"),
      JSON.stringify({ categories: [{ packages: names }, { packages: [names[0]] }] })
    );
    for (const name of names) {
      if (!missing.includes(name)) writeFileSync(join(workspace, "dist/pkg", `${name}.html`), "");
    }
    return spawnSync(process.execPath, [tsxCli, script], { cwd: workspace, encoding: "utf8" });
  } finally {
    rmSync(workspace, { recursive: true });
  }
}

assert.equal(verifyWithout([]).status, 0);
assert.equal(verifyWithout(["@scope/chart.js"]).status, 0);
const failed = verifyWithout(["package-1", "@scope/chart.js"]);
assert.equal(failed.status, 1);
assert.match(failed.stderr, /8 of 10 catalog packages .* missing: package-1, @scope\/chart\.js/);
