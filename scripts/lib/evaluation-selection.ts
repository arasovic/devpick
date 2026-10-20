import { MAX_PACKAGES_PER_CATEGORY } from "./discovery-targeting";

export const MIN_SCORE = 70;
export const DEFAULT_MAX_APPROVE = 3;
export const MAX_CANDIDATES_PER_CALL = 20;

export interface EvaluationDecision {
  name: string;
  decision: "approve" | "reject" | "blocklist";
  score: number;
  reasoning: string;
  categoryOverride?: string;
}

export interface EvaluationCandidate {
  name: string;
  suggestedCategory: string;
}

export interface EvaluationSelection {
  approved: EvaluationDecision[];
  rejected: EvaluationDecision[];
  blocklisted: EvaluationDecision[];
  deferred: EvaluationDecision[];
  sorted: EvaluationDecision[];
}

export interface EvaluationOptions {
  dryRun: boolean;
  maxApprove: number;
}

function parsePositiveInteger(value: string | undefined, source: string): number {
  const parsed = value && /^\d+$/.test(value) ? Number(value) : Number.NaN;
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error(`${source} must be a positive integer`);
  }
  return parsed;
}

export function parseEvaluationOptions(
  args: string[],
  maxApproveEnv: string | undefined,
  defaultMaxApprove: number
): EvaluationOptions {
  const options: EvaluationOptions = {
    dryRun: false,
    maxApprove: parsePositiveInteger(
      maxApproveEnv ?? String(defaultMaxApprove),
      "MAX_AUTO_APPROVE"
    ),
  };
  const seen = new Set<string>();

  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    if (flag === "--" && index === 0) continue;
    if (flag !== "--dry-run" && flag !== "--max") {
      throw new Error(`Unknown evaluation option: ${flag}`);
    }
    if (seen.has(flag)) throw new Error(`Duplicate evaluation option: ${flag}`);
    seen.add(flag);
    if (flag === "--dry-run") {
      options.dryRun = true;
    } else {
      options.maxApprove = parsePositiveInteger(args[++index], flag);
    }
  }

  return options;
}

export function selectEvaluationDecisions(
  decisions: EvaluationDecision[],
  candidates: EvaluationCandidate[],
  categoryCounts: Map<string, number>,
  minScore: number,
  maxApprove: number
): EvaluationSelection {
  const candidateCategories = new Map(
    candidates.map((candidate) => [candidate.name, candidate.suggestedCategory])
  );
  const reservedSlots = new Map<string, number>();
  const approved: EvaluationDecision[] = [];
  const rejected: EvaluationDecision[] = [];
  const blocklisted: EvaluationDecision[] = [];
  const deferred: EvaluationDecision[] = [];
  const sorted = [...decisions].sort((left, right) => right.score - left.score);

  for (const decision of sorted) {
    if (decision.decision === "blocklist") {
      blocklisted.push(decision);
      continue;
    }
    if (decision.decision !== "approve" || decision.score < minScore) {
      rejected.push({ ...decision, decision: "reject" });
      continue;
    }

    const suggestedCategory = candidateCategories.get(decision.name);
    const finalCategory = decision.categoryOverride ?? suggestedCategory;
    if (!suggestedCategory || !finalCategory || finalCategory !== suggestedCategory) {
      rejected.push({
        ...decision,
        decision: "reject",
        reasoning: `${decision.reasoning} Targeted discovery rejected an out-of-target category override.`,
      });
      continue;
    }

    const currentCount = categoryCounts.get(finalCategory);
    if (currentCount === undefined) {
      rejected.push({
        ...decision,
        decision: "reject",
        reasoning: `${decision.reasoning} Target category is unavailable.`,
      });
      continue;
    }
    const reserved = reservedSlots.get(finalCategory) ?? 0;
    if (currentCount + reserved >= MAX_PACKAGES_PER_CATEGORY) {
      rejected.push({
        ...decision,
        decision: "reject",
        reasoning: `${decision.reasoning} Target category reached the ${MAX_PACKAGES_PER_CATEGORY}-package limit.`,
      });
      continue;
    }
    if (approved.length >= maxApprove) {
      deferred.push(decision);
      continue;
    }

    approved.push(decision);
    reservedSlots.set(finalCategory, reserved + 1);
  }

  return { approved, rejected, blocklisted, deferred, sorted };
}

export function chunkCandidatesByCategory<T>(
  candidatesByCategory: Map<string, T[]>,
  maxPerChunk: number
): Map<string, T[]>[] {
  const flattened = [...candidatesByCategory].flatMap(([category, items]) =>
    items.map((item) => [category, item] as const)
  );
  const chunks: Map<string, T[]>[] = [];
  for (let start = 0; start < flattened.length; start += maxPerChunk) {
    const chunk = new Map<string, T[]>();
    for (const [category, item] of flattened.slice(start, start + maxPerChunk)) {
      chunk.set(category, [...(chunk.get(category) ?? []), item]);
    }
    chunks.push(chunk);
  }
  return chunks;
}
