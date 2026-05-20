import "dotenv/config";
import { defineConfig } from "drizzle-kit";
import { requireEnv } from "./scripts/lib/env";

export default defineConfig({
  schema: "./src/lib/schema.ts",
  out: "./drizzle/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: requireEnv("DATABASE_URL"),
  },
});
