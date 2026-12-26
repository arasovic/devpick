import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const MIN_SHARE = 0.9;

const seed: { categories: { packages: string[] }[] } = JSON.parse(
  readFileSync("data/seed-packages.json", "utf8")
);
const names = [...new Set(seed.categories.flatMap(({ packages }) => packages))];
const missing = names.filter((name) => !existsSync(join("dist", "pkg", `${name}.html`)));
const built = names.length - missing.length;
const summary = `${built} of ${names.length} catalog packages have a page in dist`;

if (built < names.length * MIN_SHARE) {
  process.stderr.write(`${summary}, first missing: ${missing.slice(0, 5).join(", ")}\n`);
  process.exit(1);
}
process.stdout.write(`${summary}\n`);
