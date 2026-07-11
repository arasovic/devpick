import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { createDbWarmup } from "./db-warmup";
import * as schema from "./schema";

const sql = neon(import.meta.env.DATABASE_URL);

export const db = drizzle(sql, { schema });

export const warmupDb = createDbWarmup(async () => {
  await sql`SELECT 1`;
});
