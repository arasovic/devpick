import { db } from "./lib/db";
import {
  ecosystems,
  categories,
  packages,
  packageCategories,
} from "../src/lib/schema";
import { eq } from "drizzle-orm";
import seedData from "../data/seed-packages.json";

async function main() {
  console.log("Seeding database...");

  const [ecosystem] = await db
    .insert(ecosystems)
    .values({ slug: "npm", name: "npm", registryUrl: "https://registry.npmjs.org" })
    .onConflictDoUpdate({
      target: ecosystems.slug,
      set: { name: "npm", registryUrl: "https://registry.npmjs.org" },
    })
    .returning();

  console.log(`Ecosystem: ${ecosystem.name} (id: ${ecosystem.id})`);

  let categoryCount = 0;
  let packageCount = 0;
  let linkCount = 0;

  const packageIdCache = new Map<string, number>();

  for (const cat of seedData.categories) {
    const [category] = await db
      .insert(categories)
      .values({ slug: cat.slug, name: cat.name })
      .onConflictDoUpdate({
        target: categories.slug,
        set: { name: cat.name },
      })
      .returning();

    categoryCount++;

    for (const pkgName of cat.packages) {
      let pkgId = packageIdCache.get(pkgName);

      if (!pkgId) {
        const [pkg] = await db
          .insert(packages)
          .values({ name: pkgName, ecosystemId: ecosystem.id })
          .onConflictDoUpdate({
            target: [packages.ecosystemId, packages.name],
            set: { ecosystemId: ecosystem.id },
          })
          .returning();

        pkgId = pkg.id;
        packageIdCache.set(pkgName, pkgId);
        packageCount++;
      }

      await db
        .insert(packageCategories)
        .values({ packageId: pkgId, categoryId: category.id })
        .onConflictDoNothing();

      linkCount++;
    }
  }

  console.log(
    `Done: 1 ecosystem, ${categoryCount} categories, ${packageCount} packages, ${linkCount} links`,
  );
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
