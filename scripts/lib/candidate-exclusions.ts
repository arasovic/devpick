interface ExistingCandidate {
  name: string;
  status: string;
}

export function buildCandidateExclusionSets(
  existingCandidates: ExistingCandidate[],
  fileBlocklist: Iterable<string>
): { candidateNames: Set<string>; blockedNames: Set<string> } {
  const candidateNames = new Set(existingCandidates.map((candidate) => candidate.name));
  const blockedNames = new Set(
    existingCandidates
      .filter((candidate) => candidate.status === "blocklisted" || candidate.status === "rejected")
      .map((candidate) => candidate.name)
  );

  for (const name of fileBlocklist) blockedNames.add(name);

  return { candidateNames, blockedNames };
}
