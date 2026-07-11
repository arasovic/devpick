import "dotenv/config";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { createDbWarmup } from "../../src/lib/db-warmup";
import * as schema from "../../src/lib/schema";
import { requireEnv } from "./env";

export const sql = neon(requireEnv("DATABASE_URL"));

export const db = drizzle(sql, { schema });

export const warmupDb = createDbWarmup(async () => {
  await sql`SELECT 1`;
});
