import "dotenv/config";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { inArray } from "drizzle-orm";
import { candidates } from "../src/lib/schema";
import { db, warmupDb } from "./lib/db";
import {
  findInvalidCandidateApprovals,
  getSeedPromotionCategoryDeltas,
  validateSeedPromotion,
} from "./lib/seed-promotion";
import { writeStepOutput, writeStepSummary } from "./lib/step-summary";
import {
  assertApprovedPackagesMatchSeed,
  buildCandidateDecisionFinalization,
} from "./lib/candidate-decision-finalization";
import { persistCandidateStatusUpdates } from "./lib/candidate-status-persistence";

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
  const categoryDeltas = getSeedPromotionCategoryDeltas(baseSeed, currentSeed);
  const candidateReport = JSON.parse(readFileSync("data/candidates.json", "utf8"));
  const finalization = buildCandidateDecisionFinalization(candidateReport, new Date());
  assertApprovedPackagesMatchSeed(finalization.approvedTargets, categoryDeltas);

  if (finalization.updates.length > 0) {
    const finalizedCount = await persistCandidateStatusUpdates(
      finalization.updates,
      finalization.revision,
      "candidate decision finalization did not match every report row",
      true
    );
    console.info(`Candidate decisions finalized: ${finalizedCount}`);
  }

  if (addedPackages.length === 0) {
    writeStepOutput("promote", "false");
    writeStepOutput("names", "");
    writeStepSummary(
      `## Seed Promotion\n\nCandidate decisions finalized: ${finalization.updates.length}\n\nNo category coverage change.\n`
    );
    console.info("Seed promotion contains no new packages");
    return;
  }

  if (finalization.updates.length === 0) await warmupDb();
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
  const deltaRows = categoryDeltas
    .map(
      (delta) =>
        `| \`${delta.slug}\` | ${delta.before} | ${delta.addedPackages.map((name) => `\`${name}\``).join(", ")} | ${delta.after} |`
    )
    .join("\n");
  writeStepSummary(`## Seed Promotion

Candidate decisions finalized: ${finalization.updates.length}

| Category | Before | Added | After |
|----------|--------|-------|-------|
${deltaRows}
`);
  console.info(`Seed promotion validated: ${addedPackages.join(", ")}`);
}

main().catch((error) => {
  console.error(`[FATAL] Seed promotion validation failed: ${(error as Error).message}`);
  process.exit(1);
});
