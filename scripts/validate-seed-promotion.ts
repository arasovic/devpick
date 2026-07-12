import "dotenv/config";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { inArray } from "drizzle-orm";
import { candidates } from "../src/lib/schema";
import { db, warmupDb } from "./lib/db";
import { findInvalidCandidateApprovals, validateSeedPromotion } from "./lib/seed-promotion";
import { writeStepOutput } from "./lib/step-summary";

async function main() {
  const args = process.argv.slice(2);
  const baseIndex = args.indexOf("--base-ref");
  const baseRef = baseIndex >= 0 ? args[baseIndex + 1] : undefined;

  if (!baseRef || !/^[a-f0-9]{40}$/.test(baseRef)) {
    throw new Error("--base-ref must be a full commit SHA");
  }

  const baseSeed = JSON.parse(
    execFileSync("git", ["show", `${baseRef}:data/seed-packages.json`], {
      encoding: "utf8",
    })
  );
  const currentSeed = JSON.parse(readFileSync("data/seed-packages.json", "utf8"));
  const addedPackages = validateSeedPromotion(baseSeed, currentSeed);

  if (addedPackages.length === 0) {
    writeStepOutput("promote", "false");
    writeStepOutput("names", "");
    console.info("Seed promotion contains no new packages");
    return;
  }

  await warmupDb();
  const rows = await db
    .select({ name: candidates.name, status: candidates.status })
    .from(candidates)
    .where(inArray(candidates.name, addedPackages));
  const invalidPackages = findInvalidCandidateApprovals(addedPackages, rows);

  if (invalidPackages.length > 0) {
    throw new Error(
      `Seed promotion candidates must be approved in Neon: ${invalidPackages.join(", ")}`
    );
  }

  writeStepOutput("promote", "true");
  writeStepOutput("names", addedPackages.join(","));
  console.info(`Seed promotion validated: ${addedPackages.join(", ")}`);
}

main().catch((error) => {
  console.error(`[FATAL] Seed promotion validation failed: ${(error as Error).message}`);
  process.exit(1);
});
