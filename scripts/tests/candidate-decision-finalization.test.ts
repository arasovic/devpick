import assert from "node:assert/strict";
import {
  assertApprovedPackagesMatchSeed,
  buildCandidateDecisionFinalization,
  buildClosedCandidateDecisionFinalization,
} from "../lib/discovery/candidate-decision-finalization";
import { buildCandidateStatusPersistencePayload } from "../lib/discovery/candidate-status-updates";

const reviewedAt = new Date("2026-07-13T00:00:00.000Z");
const revision = "eval:00000000-0000-4000-8000-000000000001";
const finalization = buildCandidateDecisionFinalization(
  {
    generatedAt: "2026-07-13T00:00:00.000Z",
    batch: revision,
    candidates: [
      { name: "approved-package", suggestedCategory: "queue", decision: "approve", extra: true },
      { name: "rejected-package", suggestedCategory: "queue", decision: "reject" },
      {
        name: "filtered-package",
        suggestedCategory: "queue",
        decision: "reject",
        rejectionReason: "filter_override",
      },
      { name: "blocked-package", suggestedCategory: "queue", decision: "blocklist" },
      { name: "deferred-package", suggestedCategory: "queue", decision: "pending" },
    ],
  },
  reviewedAt
);

assert.deepEqual(finalization.approvedNames, ["approved-package"]);
assert.equal(finalization.revision, revision);
assert.deepEqual(finalization.approvedTargets, [{ name: "approved-package", category: "queue" }]);
assert.deepEqual(
  finalization.updates.map((update) => ({ name: update.name, status: update.status })),
  [
    { name: "approved-package", status: "approved" },
    { name: "filtered-package", status: "rejected" },
    { name: "rejected-package", status: "rejected" },
    { name: "blocked-package", status: "blocklisted" },
  ]
);
assert.equal(
  finalization.updates.find((update) => update.name === "filtered-package")?.reject_reason,
  "filter_override"
);
assert.deepEqual(
  buildClosedCandidateDecisionFinalization(
    {
      batch: revision,
      candidates: [
        { name: "approved-package", suggestedCategory: "queue", decision: "approve" },
        { name: "rejected-package", suggestedCategory: "queue", decision: "reject" },
        { name: "blocked-package", suggestedCategory: "queue", decision: "blocklist" },
        { name: "deferred-package", suggestedCategory: "queue", decision: "pending" },
      ],
    },
    reviewedAt
  ),
  {
    revision,
    updates: ["approved-package", "rejected-package", "blocked-package"].map((name) => ({
      name,
      status: "rejected",
      reviewed_at: reviewedAt.toISOString(),
      reject_reason: "pr_closed_unmerged",
    })),
  }
);
assert.deepEqual(
  buildCandidateStatusPersistencePayload(finalization.updates, finalization.revision, true).map(
    ({ name, revision, allow_closed_discard_transition }) => ({
      name,
      revision,
      allow_closed_discard_transition,
    })
  ),
  finalization.updates.map(({ name }) => ({
    name,
    revision,
    allow_closed_discard_transition: true,
  }))
);
assertApprovedPackagesMatchSeed(finalization.approvedTargets, [
  { slug: "queue", before: 1, addedPackages: ["approved-package"], after: 2 },
]);
assert.throws(
  () => assertApprovedPackagesMatchSeed(finalization.approvedTargets, []),
  /exactly match seed additions/
);
assert.throws(
  () =>
    assertApprovedPackagesMatchSeed(finalization.approvedTargets, [
      { slug: "auth", before: 1, addedPackages: ["approved-package"], after: 2 },
    ]),
  /exactly match seed additions/
);
assert.throws(
  () =>
    buildCandidateDecisionFinalization(
      {
        batch: "eval:00000000-0000-4000-8000-000000000002",
        candidates: [
          { name: "duplicate", suggestedCategory: "queue", decision: "approve" },
          { name: "duplicate", suggestedCategory: "queue", decision: "reject" },
        ],
      },
      reviewedAt
    ),
  /unique package names/
);
assert.throws(
  () =>
    buildCandidateDecisionFinalization(
      {
        batch: "2026-W29",
        candidates: [],
      },
      reviewedAt
    ),
  /Invalid candidate evaluation revision/
);
