import { sql } from "drizzle-orm";
import seedData from "../data/seed-packages.json";
import { db, warmupDb } from "./lib/db";
import { buildSeedLinkRows, selectSeedPackageNames } from "./lib/discovery/seed-selection";

async function main() {
  await warmupDb();
  console.info("Seeding database...");

  const categoryRows = seedData.categories.map((category) => ({
    slug: category.slug,
    name: category.name,
  }));
  const allPackageNames = Array.from(
    new Set(seedData.categories.flatMap((category) => category.packages))
  );
  const args = process.argv.slice(2);
  const scoped = args.some((argument) => argument.startsWith("--names="));
  const selectedPackageNames = selectSeedPackageNames(allPackageNames, args);
  const packageRows = selectedPackageNames.map((name) => ({ name }));
  const linkRows = buildSeedLinkRows(seedData.categories, selectedPackageNames);

  const categoryPayload = JSON.stringify(categoryRows);
  const packagePayload = JSON.stringify(packageRows);
  const linkPayload = JSON.stringify(linkRows);

  const categoryQuery = scoped
    ? db.execute(sql`
        INSERT INTO categories (slug, name)
        SELECT payload.slug, payload.name
        FROM jsonb_to_recordset(${categoryPayload}::jsonb) AS payload(slug text, name text)
        ON CONFLICT (slug) DO NOTHING
      `)
    : db.execute(sql`
        INSERT INTO categories (slug, name)
        SELECT payload.slug, payload.name
        FROM jsonb_to_recordset(${categoryPayload}::jsonb) AS payload(slug text, name text)
        ON CONFLICT (slug) DO UPDATE
        SET name = excluded.name
      `);

  await db.batch([
    db.execute(sql`
      INSERT INTO ecosystems (slug, name, registry_url)
      VALUES ('npm', 'npm', 'https://registry.npmjs.org')
      ON CONFLICT (slug) DO UPDATE
      SET name = excluded.name, registry_url = excluded.registry_url
    `),
    categoryQuery,
    db.execute(sql`
      INSERT INTO packages (name, ecosystem_id)
      SELECT payload.name, ecosystems.id
      FROM jsonb_to_recordset(${packagePayload}::jsonb) AS payload(name text)
      JOIN ecosystems ON ecosystems.slug = 'npm'
      ON CONFLICT (ecosystem_id, name) DO UPDATE
      SET ecosystem_id = excluded.ecosystem_id
    `),
    db.execute(sql`
      INSERT INTO package_categories (package_id, category_id)
      SELECT packages.id, categories.id
      FROM jsonb_to_recordset(${linkPayload}::jsonb)
        AS payload(package_name text, category_slug text)
      JOIN ecosystems ON ecosystems.slug = 'npm'
      JOIN packages
        ON packages.ecosystem_id = ecosystems.id
        AND packages.name = payload.package_name
      JOIN categories ON categories.slug = payload.category_slug
      ON CONFLICT DO NOTHING
    `),
  ]);

  console.info(
    `Done: 1 ecosystem, ${categoryRows.length} categories, ${packageRows.length} packages, ${linkRows.length} links`
  );
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
