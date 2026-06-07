import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "../../../src/lib/schema";

export function createMcpDb(databaseUrl: string) {
  return drizzle(neon(databaseUrl), { schema });
}

export type McpDb = ReturnType<typeof createMcpDb>;
