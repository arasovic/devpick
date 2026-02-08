import type { APIRoute } from "astro";
import { db } from "../lib/db";
import { packages, comparisons, categories } from "../lib/schema";
import { count } from "drizzle-orm";

export const GET: APIRoute = async () => {
  try {
    const [packagesCount, comparisonsCount, categoriesCount] = await Promise.all([
      db.select({ total: count() }).from(packages),
      db.select({ total: count() }).from(comparisons),
      db.select({ total: count() }).from(categories),
    ]);

    return new Response(
      JSON.stringify({
        status: "ok",
        note: "Static build-time snapshot",
        lastBuild: new Date().toISOString(),
        stats: {
          packages: packagesCount[0].total,
          comparisons: comparisonsCount[0].total,
          categories: categoriesCount[0].total,
        },
      }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "public, max-age=3600",
        },
      }
    );
  } catch (error) {
    return new Response(
      JSON.stringify({
        status: "error",
        note: "Static build-time snapshot",
        error: "Database query failed",
        lastBuild: new Date().toISOString(),
      }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }
    );
  }
};
