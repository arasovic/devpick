import { existsSync, readFileSync } from "node:fs";
import { z } from "zod";

interface ExistingCandidate {
  name: string;
  status: string;
}

const blocklistFileSchema = z.object({ packages: z.array(z.string().min(1)) });

export function loadBlocklist(path: string): string[] {
  if (!existsSync(path)) {
    console.warn(`[WARN] ${path} not found, using an empty blocklist`);
    return [];
  }
  const parsed = blocklistFileSchema.safeParse(JSON.parse(readFileSync(path, "utf-8")));
  if (!parsed.success) {
    throw new Error(`Invalid blocklist ${path}: ${z.prettifyError(parsed.error)}`);
  }
  return parsed.data.packages;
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
