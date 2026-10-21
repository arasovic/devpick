import { readFileSync, existsSync } from "fs";
import { resolve } from "path";
import { roleModelPolicySchema, type AiRole, type RoleModelPolicy } from "./ai-model-policy";

export const REASONING_EFFORTS = ["none", "low", "medium", "high"] as const;
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

interface ProviderConfig {
  model: string;
  baseURL: string;
  apiKeyEnv: string;
  reasoningEffort?: ReasoningEffort;
}

type ModelRef = string | ProviderConfig;

interface AiOverrides {
  models: Record<string, ModelRef>;
  roles?: Partial<Record<AiRole, RoleModelPolicy>>;
  packages: Record<string, { tier?: string; context?: string }>;
  comparisons: Record<string, { context?: string }>;
  categories: Record<string, { context?: string }>;
}

const OVERRIDES_PATH = resolve(import.meta.dirname, "../../data/ai-overrides.json");

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

const EMPTY: AiOverrides = {
  models: {
    default: {
      model: "openai/gpt-6-luna",
      baseURL: OPENROUTER_BASE_URL,
      apiKeyEnv: "OPENROUTER_API_KEY",
      reasoningEffort: "none",
    },
  },
  packages: {},
  comparisons: {},
  categories: {},
};

let cached: AiOverrides | null = null;

export function loadOverrides(): AiOverrides {
  if (cached) return cached;

  if (!existsSync(OVERRIDES_PATH)) {
    cached = EMPTY;
    return cached;
  }

  try {
    cached = JSON.parse(readFileSync(OVERRIDES_PATH, "utf-8")) as AiOverrides;
  } catch (err) {
    const msg = `Failed to parse ai-overrides.json: ${(err as Error).message}`;
    if (process.argv.includes("--dry-run")) {
      console.warn(`Warning: ${msg}, using defaults for dry-run`);
      cached = EMPTY;
    } else {
      throw new Error(msg);
    }
  }

  return cached;
}

export type RolePolicyDiscovery =
  | { ok: true; policy: RoleModelPolicy }
  | { ok: false; code: "role_policy_unconfigured" };

export function resolveRolePolicy(
  role: AiRole,
  mode: "dry-run" | "execution"
): RolePolicyDiscovery {
  const policy = loadOverrides().roles?.[role];
  if (!policy) {
    if (mode === "dry-run") return { ok: false, code: "role_policy_unconfigured" };
    throw new Error(`Role policy unconfigured for ${role}`);
  }
  return { ok: true, policy: roleModelPolicySchema.parse(policy) };
}

export function getPackageOverride(name: string) {
  return loadOverrides().packages[name];
}

export function getComparisonOverride(slug: string) {
  return loadOverrides().comparisons[slug];
}

export function getCategoryOverride(slug: string) {
  return loadOverrides().categories[slug];
}

export interface ResolvedModel {
  model: string;
  baseURL?: string;
  apiKey?: string;
  reasoningEffort?: ReasoningEffort;
}

export function resolveModel(tier?: string): ResolvedModel {
  const overrides = loadOverrides();
  const tierKey = tier ?? "default";
  const ref = overrides.models[tierKey] ?? overrides.models.default;

  if (typeof ref === "string") {
    return { model: ref, baseURL: OPENROUTER_BASE_URL, apiKey: process.env.OPENROUTER_API_KEY };
  }

  const apiKey = process.env[ref.apiKeyEnv];
  if (!apiKey) {
    const fallbackKey = process.env.OPENROUTER_API_KEY;
    const fallbackModel = process.env.AI_MODEL ?? "google/gemini-2.5-flash-lite";
    console.warn(`Warning: ${ref.apiKeyEnv} not set, falling back to ${fallbackModel}`);
    return { model: fallbackModel, baseURL: OPENROUTER_BASE_URL, apiKey: fallbackKey };
  }

  if (ref.reasoningEffort === undefined) return { model: ref.model, baseURL: ref.baseURL, apiKey };
  if (!REASONING_EFFORTS.includes(ref.reasoningEffort)) {
    throw new Error(`Unknown reasoning effort for ${tierKey}: ${ref.reasoningEffort}`);
  }
  return { model: ref.model, baseURL: ref.baseURL, apiKey, reasoningEffort: ref.reasoningEffort };
}

export function baseModelName(model: string): string {
  const slash = model.lastIndexOf("/");
  return slash === -1 ? model : model.slice(slash + 1);
}

export function sameModel(a: string | null | undefined, b: string): boolean {
  if (!a) return false;
  return baseModelName(a) === baseModelName(b);
}

export function getEffectiveTier(packageNames: string[]): string | undefined {
  const overrides = loadOverrides();
  for (const name of packageNames) {
    const pkg = overrides.packages[name];
    if (pkg?.tier) return pkg.tier;
  }
  return undefined;
}

export function mergeContext(...parts: (string | undefined | null)[]): string | undefined {
  const filtered = parts.filter(Boolean) as string[];
  return filtered.length > 0 ? filtered.join("\n") : undefined;
}

export function buildComparisonContext(
  slug: string,
  packageAName: string,
  packageBName: string
): string | undefined {
  const packageAContext = getPackageOverride(packageAName)?.context;
  const packageBContext = getPackageOverride(packageBName)?.context;
  return mergeContext(
    packageAContext ? `About ${packageAName}: ${packageAContext}` : undefined,
    packageBContext ? `About ${packageBName}: ${packageBContext}` : undefined,
    getComparisonOverride(slug)?.context
  );
}
