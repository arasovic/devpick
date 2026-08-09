import type { RoleModelPolicy } from "./ai-model-policy";

export const COMPOSITE_CANARY_CAP = 0.15;
export const COMPOSITE_CANARY_FIXTURE_IDS = ["got-vs-superagent", "summary-got"] as const;
export const COMPOSITE_CANARY_ROLE_LIMITS = {
  content_writer: { maxInputBytes: 20_000, maxOutputTokens: 3_000 },
  content_auditor: { maxInputBytes: 60_000, maxOutputTokens: 6_000 },
} as const;

const WRITER_POLICY: RoleModelPolicy = {
  role: "content_writer",
  model: "openai/gpt-5.4-mini",
  reasoningEffort: "low",
  maxInputPricePerMillion: 0.75,
  maxOutputPricePerMillion: 4.5,
  maxOutputTokens: COMPOSITE_CANARY_ROLE_LIMITS.content_writer.maxOutputTokens,
  promptVersion: "v1",
};

const AUDITOR_POLICY: RoleModelPolicy = {
  role: "content_auditor",
  model: "google/gemini-2.5-flash-lite",
  reasoningEffort: null,
  maxInputPricePerMillion: 0.1,
  maxOutputPricePerMillion: 0.4,
  maxOutputTokens: COMPOSITE_CANARY_ROLE_LIMITS.content_auditor.maxOutputTokens,
  promptVersion: "v1",
};

export function buildCompositeCanaryPolicies(): [RoleModelPolicy, RoleModelPolicy] {
  return [{ ...WRITER_POLICY }, { ...AUDITOR_POLICY }];
}

function worstCaseRoleCost(policy: RoleModelPolicy, maxInputBytes: number): number {
  return (
    (maxInputBytes / 1_000_000) * policy.maxInputPricePerMillion +
    (policy.maxOutputTokens / 1_000_000) * policy.maxOutputPricePerMillion
  );
}

export interface CompositeCanaryPlan {
  fixtureIds: string[];
  approvedCap: number;
  worstCaseCalls: number;
  worstCaseCost: number;
  roles: Array<{
    role: RoleModelPolicy["role"];
    model: string;
    maxInputBytes: number;
    maxOutputTokens: number;
  }>;
}

export function planCompositeCanary(approvedCap: number): CompositeCanaryPlan {
  if (!Number.isFinite(approvedCap) || approvedCap <= 0) {
    throw new Error("Approved cap must be a positive finite number");
  }
  if (approvedCap > COMPOSITE_CANARY_CAP) {
    throw new Error(`Approved cap must not exceed $${COMPOSITE_CANARY_CAP.toFixed(2)}`);
  }
  const [writerPolicy, auditorPolicy] = buildCompositeCanaryPolicies();
  const writerCost = worstCaseRoleCost(
    writerPolicy,
    COMPOSITE_CANARY_ROLE_LIMITS.content_writer.maxInputBytes
  );
  const auditorCost = worstCaseRoleCost(
    auditorPolicy,
    COMPOSITE_CANARY_ROLE_LIMITS.content_auditor.maxInputBytes
  );
  const worstCaseCost = Number(
    (COMPOSITE_CANARY_FIXTURE_IDS.length * 2 * (writerCost + auditorCost)).toFixed(4)
  );
  if (worstCaseCost > approvedCap) {
    throw new Error(
      `Composite canary worst-case cost $${worstCaseCost.toFixed(4)} exceeds the approved cap $${approvedCap.toFixed(4)}`
    );
  }
  return {
    fixtureIds: [...COMPOSITE_CANARY_FIXTURE_IDS],
    approvedCap,
    worstCaseCalls: COMPOSITE_CANARY_FIXTURE_IDS.length * 4,
    worstCaseCost,
    roles: [
      {
        role: writerPolicy.role,
        model: writerPolicy.model,
        maxInputBytes: COMPOSITE_CANARY_ROLE_LIMITS.content_writer.maxInputBytes,
        maxOutputTokens: writerPolicy.maxOutputTokens,
      },
      {
        role: auditorPolicy.role,
        model: auditorPolicy.model,
        maxInputBytes: COMPOSITE_CANARY_ROLE_LIMITS.content_auditor.maxInputBytes,
        maxOutputTokens: auditorPolicy.maxOutputTokens,
      },
    ],
  };
}

export function parseCompositeCanaryOptions(args: string[]): {
  yes: boolean;
  maxCost: number;
} {
  let yes = false;
  let maxCost: number | null = null;
  for (const arg of args) {
    if (arg === "--") continue;
    if (arg === "--yes") {
      yes = true;
      continue;
    }
    if (arg.startsWith("--max-cost=")) {
      const raw = arg.slice("--max-cost=".length);
      const parsed = Number(raw);
      if (raw === "" || !Number.isFinite(parsed) || parsed <= 0) {
        throw new Error("--max-cost must be a positive finite number");
      }
      maxCost = parsed;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }
  if (yes && maxCost === null) throw new Error("--yes requires --max-cost");
  return { yes, maxCost: maxCost ?? COMPOSITE_CANARY_CAP };
}
