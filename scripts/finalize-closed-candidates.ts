import "dotenv/config";
import { readFileSync } from "node:fs";
import { buildClosedCandidateDecisionFinalization } from "./lib/discovery/candidate-decision-finalization";
import { persistCandidateStatusUpdates } from "./lib/discovery/candidate-status-persistence";
import { db, warmupDb } from "./lib/db";
import { writeStepSummary } from "./lib/step-summary";

async function main() {
  const report = JSON.parse(readFileSync("data/candidates.json", "utf8"));
  const finalization = buildClosedCandidateDecisionFinalization(report, new Date());
  const finalizedCount = await persistCandidateStatusUpdates(
    { db, warmupDb },
    finalization.updates,
    finalization.revision,
    "closed PR finalization did not match every candidate decision"
  );
  writeStepSummary(`## Closed Automation PR

Discarded candidate decisions: ${finalizedCount}

Deferred candidates remain pending for the next weekly evaluation.
`);
  console.info(`Closed PR candidate decisions discarded: ${finalizedCount}`);
}

main().catch((error) => {
  console.error(`[FATAL] Closed PR finalization failed: ${(error as Error).message}`);
  process.exit(1);
});
