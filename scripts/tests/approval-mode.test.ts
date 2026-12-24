import assert from "node:assert/strict";
import { parseApprovalOptions } from "../lib/discovery/approval-options";
import { runApprovalProduction } from "../lib/discovery/approval-production";
import { buildCandidateStatusUpdates } from "../lib/discovery/candidate-status-updates";

assert.deepEqual(parseApprovalOptions([]), {
  dryRun: false,
  autoCollect: false,
  preparePr: false,
});
assert.deepEqual(parseApprovalOptions(["--dry-run"]), {
  dryRun: true,
  autoCollect: false,
  preparePr: false,
});
assert.deepEqual(parseApprovalOptions(["--prepare-pr"]), {
  dryRun: false,
  autoCollect: false,
  preparePr: true,
});
assert.deepEqual(parseApprovalOptions(["--auto-collect"]), {
  dryRun: false,
  autoCollect: true,
  preparePr: false,
});
assert.throws(() => parseApprovalOptions(["--prepare-pr", "--auto-collect"]), /cannot be combined/);
assert.throws(() => parseApprovalOptions(["--prepare-p"]), /Unknown approval option/);
assert.throws(() => parseApprovalOptions(["--dry-run", "--dry-run"]), /Duplicate approval option/);
assert.throws(() => parseApprovalOptions(["approve"]), /Unknown approval option/);
assert.deepEqual(parseApprovalOptions(["--", "--prepare-pr"]), {
  dryRun: false,
  autoCollect: false,
  preparePr: true,
});

const calls: string[] = [];
const dependencies = {
  seed: () => calls.push("seed"),
  collect: (names: string[]) => calls.push(`collect:${names.join(",")}`),
};

runApprovalProduction(parseApprovalOptions(["--prepare-pr"]), ["zod"], dependencies);
assert.deepEqual(calls, []);

runApprovalProduction(parseApprovalOptions([]), ["zod"], dependencies);
assert.deepEqual(calls, ["seed"]);

calls.length = 0;
runApprovalProduction(parseApprovalOptions(["--auto-collect"]), ["zod", "valibot"], dependencies);
assert.deepEqual(calls, ["seed", "collect:zod,valibot"]);

assert.throws(
  () =>
    runApprovalProduction(parseApprovalOptions([]), ["zod"], {
      seed: () => {
        throw new Error("seed failed");
      },
      collect: () => undefined,
    }),
  /seed failed/
);

const reviewedAt = new Date("2026-07-12T00:00:00.000Z");
assert.deepEqual(
  buildCandidateStatusUpdates(
    {
      approved: ["approved-package"],
      filtered: ["filtered-package"],
      rejected: ["rejected-package"],
      blocklisted: ["blocked-package"],
    },
    reviewedAt
  ),
  [
    {
      name: "approved-package",
      status: "approved",
      reviewed_at: reviewedAt.toISOString(),
      reject_reason: null,
    },
    {
      name: "filtered-package",
      status: "rejected",
      reviewed_at: reviewedAt.toISOString(),
      reject_reason: "filter_override",
    },
    {
      name: "rejected-package",
      status: "rejected",
      reviewed_at: reviewedAt.toISOString(),
      reject_reason: "manual_reject",
    },
    {
      name: "blocked-package",
      status: "blocklisted",
      reviewed_at: reviewedAt.toISOString(),
      reject_reason: "blocklisted",
    },
  ]
);

assert.throws(
  () =>
    buildCandidateStatusUpdates(
      {
        approved: ["duplicate-package"],
        filtered: [],
        rejected: ["duplicate-package"],
        blocklisted: [],
      },
      reviewedAt
    ),
  /unique package names/
);

assert.throws(
  () =>
    buildCandidateStatusUpdates(
      {
        approved: ["duplicate-package", "duplicate-package"],
        filtered: [],
        rejected: [],
        blocklisted: [],
      },
      reviewedAt
    ),
  /unique package names/
);
