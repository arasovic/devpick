import assert from "node:assert/strict";
import { requireEnv } from "../../src/lib/env";

assert.equal(
  requireEnv("DATABASE_URL", { DATABASE_URL: "postgres://example" }),
  "postgres://example"
);

assert.throws(
  () => requireEnv("DATABASE_URL", {}),
  /DATABASE_URL environment variable is required/
);

assert.throws(
  () => requireEnv("DATABASE_URL", { DATABASE_URL: "   " }),
  /DATABASE_URL environment variable is required/
);
