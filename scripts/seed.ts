import { sql } from "drizzle-orm";
import { db } from "./lib/db";
import { ecosystems, categories, packages, packageCategories } from "../src/lib/schema";
import seedData from "../data/seed-packages.json";

async function main() {
  console.info("Seeding database...");

  const [ecosystem] = await db
    .insert(ecosystems)
    .values({ slug: "npm", name: "npm", registryUrl: "https://registry.npmjs.org" })
    .onConflictDoUpdate({
      target: ecosystems.slug,
      set: { name: sql`excluded.name`, registryUrl: sql`excluded.registry_url` },
    })
    .returning();

  console.info(`Ecosystem: ${ecosystem.name} (id: ${ecosystem.id})`);

  const categoryRows = seedData.categories.map((cat) => ({
    slug: cat.slug,
    name: cat.name,
  }));

  const insertedCategories = await db
    .insert(categories)
    .values(categoryRows)
    .onConflictDoUpdate({
      target: categories.slug,
      set: { name: sql`excluded.name` },
    })
    .returning();

  const categoryIdBySlug = new Map(insertedCategories.map((c) => [c.slug, c.id]));

  const allPackageNames = Array.from(
    new Set(seedData.categories.flatMap((cat) => cat.packages))
  );

  const packageRows = allPackageNames.map((name) => ({
    name,
    ecosystemId: ecosystem.id,
  }));

  const insertedPackages = await db
    .insert(packages)
    .values(packageRows)
    .onConflictDoUpdate({
      target: [packages.ecosystemId, packages.name],
      set: { ecosystemId: sql`excluded.ecosystem_id` },
    })
    .returning();

  const packageIdByName = new Map(insertedPackages.map((p) => [p.name, p.id]));

  const linkRows = seedData.categories.flatMap((cat) => {
    const categoryId = categoryIdBySlug.get(cat.slug);
    if (!categoryId) return [];
    return cat.packages
      .map((pkgName) => {
        const packageId = packageIdByName.get(pkgName);
        if (!packageId) return null;
        return { packageId, categoryId };
      })
      .filter((row): row is { packageId: number; categoryId: number } => row !== null);
  });

  if (linkRows.length > 0) {
    await db.insert(packageCategories).values(linkRows).onConflictDoNothing();
  }

  console.info(
    `Done: 1 ecosystem, ${insertedCategories.length} categories, ${insertedPackages.length} packages, ${linkRows.length} links`
  );
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
