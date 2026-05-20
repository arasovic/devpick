import "dotenv/config";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "../../src/lib/schema";
import { requireEnv } from "./env";

const sql = neon(requireEnv("DATABASE_URL"));

export const db = drizzle(sql, { schema });

let warmedUp = false;

export async function warmupDb(): Promise<void> {
  if (warmedUp) return;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await sql`SELECT 1`;
      warmedUp = true;
      return;
    } catch {
      if (attempt < 3) await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
  try {
    await sql`SELECT 1`;
    warmedUp = true;
  } catch (err) {
    throw new Error("Database warmup failed after 3 retries", { cause: err });
  }
}
