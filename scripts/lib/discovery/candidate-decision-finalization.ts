import { z } from "zod";
import {
  buildCandidateStatusUpdates,
  type CandidateStatusUpdate,
} from "./candidate-status-updates";
import type { SeedPromotionCategoryDelta } from "./seed-promotion";

const evaluationRevisionPattern =
  /^eval:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const candidateDecisionReportSchema = z.object({
  batch: z.string().regex(evaluationRevisionPattern, "Invalid candidate evaluation revision"),
  candidates: z.array(
    z.object({
      name: z.string().min(1),
      suggestedCategory: z.string().min(1),
      decision: z.enum(["approve", "reject", "blocklist", "pending"]),
      rejectionReason: z.enum(["filter_override"]).optional(),
    })
  ),
});

export interface CandidateDecisionFinalization {
  revision: string;
  updates: CandidateStatusUpdate[];
  approvedNames: string[];
  approvedTargets: { name: string; category: string }[];
}

function parseCandidateDecisionReport(input: unknown) {
  const report = candidateDecisionReportSchema.parse(input);
  const names = report.candidates.map((candidate) => candidate.name);
  if (new Set(names).size !== names.length) {
    throw new Error("Candidate decision report must contain unique package names");
  }
  return report;
}

export function buildCandidateDecisionFinalization(
  input: unknown,
  reviewedAt: Date
): CandidateDecisionFinalization {
  const report = parseCandidateDecisionReport(input);

  const approved = report.candidates
    .filter((candidate) => candidate.decision === "approve")
    .map((candidate) => candidate.name);
  const approvedTargets = report.candidates
    .filter((candidate) => candidate.decision === "approve")
    .map((candidate) => ({ name: candidate.name, category: candidate.suggestedCategory }))
    .sort((left, right) => left.name.localeCompare(right.name));
  const rejected = report.candidates
    .filter(
      (candidate) =>
        candidate.decision === "reject" && candidate.rejectionReason !== "filter_override"
    )
    .map((candidate) => candidate.name);
  const filtered = report.candidates
    .filter(
      (candidate) =>
        candidate.decision === "reject" && candidate.rejectionReason === "filter_override"
    )
    .map((candidate) => candidate.name);
  const blocklisted = report.candidates
    .filter((candidate) => candidate.decision === "blocklist")
    .map((candidate) => candidate.name);

  return {
    revision: report.batch,
    updates: buildCandidateStatusUpdates({ approved, rejected, blocklisted, filtered }, reviewedAt),
    approvedNames: approved.sort(),
    approvedTargets,
  };
}

export function buildClosedCandidateDecisionFinalization(
  input: unknown,
  reviewedAt: Date
): { revision: string; updates: CandidateStatusUpdate[] } {
  const report = parseCandidateDecisionReport(input);
  const reviewed_at = reviewedAt.toISOString();
  return {
    revision: report.batch,
    updates: report.candidates
      .filter((candidate) => candidate.decision !== "pending")
      .map((candidate) => ({
        name: candidate.name,
        status: "rejected",
        reviewed_at,
        reject_reason: "pr_closed_unmerged",
      })),
  };
}

export function assertApprovedPackagesMatchSeed(
  approvedTargets: { name: string; category: string }[],
  categoryDeltas: SeedPromotionCategoryDelta[]
): void {
  const approved = [...approvedTargets].sort((left, right) => left.name.localeCompare(right.name));
  const added = categoryDeltas
    .flatMap((delta) => delta.addedPackages.map((name) => ({ name, category: delta.slug })))
    .sort((left, right) => left.name.localeCompare(right.name));
  if (
    approved.length !== added.length ||
    approved.some(
      (target, index) =>
        target.name !== added[index].name || target.category !== added[index].category
    )
  ) {
    throw new Error("Approved candidate targets must exactly match seed additions");
  }
}
