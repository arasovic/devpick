import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import {
  monthlyDownloadsWindow,
  packageCategoryOrder,
  weeklyDownloadsWindow,
} from "../../src/lib/downloads";

const dialect = new PgDialect();
const render = (fragment: SQL) => {
  const { sql, params } = dialect.sqlToQuery(fragment);
  return { sql, params };
};

assert.deepEqual(render(weeklyDownloadsWindow), {
  sql: '"daily_downloads"."day" > (select max("daily_downloads"."day") from "daily_downloads") - 7',
  params: [],
});
assert.deepEqual(render(monthlyDownloadsWindow), {
  sql: `"monthly_downloads"."month" >= (date_trunc('month', current_date)::date - interval '12 months') and "monthly_downloads"."month" < date_trunc('month', current_date)::date`,
  params: [],
});
assert.deepEqual(render(packageCategoryOrder), {
  sql: '"package_categories"."category_id" asc',
  params: [],
});

const weeklyWindowCopy = /from\s+\$?\{?[\w.]*daily_?downloads\}?\s*\)\s*-\s*7/i;
const sourceFile = /\.(?:[cm]?[jt]sx?|astro)$/;
const copies = ["src", "scripts", "functions", "workers"].flatMap((root) =>
  readdirSync(root, { recursive: true, encoding: "utf8" })
    .map((entry) => join(root, entry))
    .filter((file) => sourceFile.test(file))
    .filter(
      (file) => !file.split("/").some((part) => part === "node_modules" || part.startsWith("."))
    )
    .filter((file) => weeklyWindowCopy.test(readFileSync(file, "utf8")))
);

assert.ok(copies.includes("src/lib/downloads.ts"));
assert.ok(copies.includes("scripts/evaluate-candidates.ts"));
assert.deepEqual(
  copies.filter(
    (file) => file !== "src/lib/downloads.ts" && file !== "scripts/evaluate-candidates.ts"
  ),
  []
);
