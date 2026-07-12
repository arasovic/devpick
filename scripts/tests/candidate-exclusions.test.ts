import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildCandidateExclusionSets } from "../lib/candidate-exclusions";

const { candidateNames, blockedNames } = buildCandidateExclusionSets(
  [
    { name: "pending-package", status: "pending" },
    { name: "evaluated-package", status: "evaluated" },
    { name: "approved-unmerged-package", status: "approved" },
    { name: "rejected-package", status: "rejected" },
    { name: "blocked-package", status: "blocklisted" },
  ],
  ["file-blocked-package"]
);

assert.deepEqual([...candidateNames].sort(), [
  "approved-unmerged-package",
  "blocked-package",
  "evaluated-package",
  "pending-package",
  "rejected-package",
]);
assert.deepEqual([...blockedNames].sort(), [
  "blocked-package",
  "file-blocked-package",
  "rejected-package",
]);

const discoverySource = readFileSync("scripts/discover-packages.ts", "utf8");
assert.match(
  discoverySource,
  /buildCandidateExclusionSets\(\s*existingCandidates,\s*fileBlocklist\s*\)/
);
