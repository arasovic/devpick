interface CandidateStatusGroups {
  approved: string[];
  filtered: string[];
  rejected: string[];
  blocklisted: string[];
}

interface CandidateStatusUpdate {
  name: string;
  status: string;
  reviewed_at: string;
  reject_reason: string | null;
}

export function buildCandidateStatusUpdates(
  groups: CandidateStatusGroups,
  reviewedAt: Date
): CandidateStatusUpdate[] {
  const reviewed_at = reviewedAt.toISOString();
  const updates = [
    ...groups.approved.map((name) => ({
      name,
      status: "approved",
      reviewed_at,
      reject_reason: null,
    })),
    ...groups.filtered.map((name) => ({
      name,
      status: "rejected",
      reviewed_at,
      reject_reason: "filter_override",
    })),
    ...groups.rejected.map((name) => ({
      name,
      status: "rejected",
      reviewed_at,
      reject_reason: "manual_reject",
    })),
    ...groups.blocklisted.map((name) => ({
      name,
      status: "blocklisted",
      reviewed_at,
      reject_reason: "blocklisted",
    })),
  ];

  if (new Set(updates.map((update) => update.name)).size !== updates.length) {
    throw new Error("Candidate decisions must contain unique package names");
  }

  return updates;
}
