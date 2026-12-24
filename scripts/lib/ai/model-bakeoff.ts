import { buildShapeCorrectionPrompt, type ContentValidationResult } from "./ai-content-shape";
import { REASONING_EFFORTS, type ReasoningEffort } from "./ai-overrides";
import { getModelPricing } from "./openai";
import { PROMPT_VARIANTS, type PromptVariant } from "./prompts";

const DEFAULT_MAX_COST = 0.25;
const MAX_ALLOWED_COST = 2.0;
const DEFAULT_MODELS = ["openai/gpt-6-luna"];
const VALUE_OPTIONS = [
  "--max-cost",
  "--models",
  "--tasks",
  "--mode",
  "--variant",
  "--effort",
  "--out",
];

const REASONING_TOKEN_ALLOWANCE = 16_000;

export interface ModelBakeoffOptions {
  approved: boolean;
  maxCost: number;
  models: string[];
  tasks: string[] | undefined;
  mode: "legacy" | "classification";
  variant: PromptVariant;
  effort: ReasoningEffort;
  outFile: string | undefined;
}

function readOption(args: string[], name: string): string | undefined {
  return args.find((arg) => arg.startsWith(`${name}=`))?.split("=")[1];
}

export function parseModelBakeoffOptions(args: string[]): ModelBakeoffOptions {
  const unknown = args.find(
    (arg) =>
      arg !== "--" &&
      arg !== "--yes" &&
      !VALUE_OPTIONS.some((option) => arg.startsWith(`${option}=`))
  );
  if (unknown !== undefined) throw new Error(`Unknown argument: ${unknown}`);
  const maxCost = Number(readOption(args, "--max-cost") ?? DEFAULT_MAX_COST);
  if (!Number.isFinite(maxCost) || maxCost <= 0 || maxCost > MAX_ALLOWED_COST) {
    throw new Error(`--max-cost must be >0 and <=${MAX_ALLOWED_COST.toFixed(2)}`);
  }
  const mode = readOption(args, "--mode") ?? "legacy";
  if (mode !== "legacy" && mode !== "classification") {
    throw new Error(`--mode must be legacy or classification, got ${mode}`);
  }
  const variantOption = readOption(args, "--variant") ?? "readme";
  const variant = PROMPT_VARIANTS.find((name) => name === variantOption);
  if (!variant) {
    throw new Error(`--variant must be ${PROMPT_VARIANTS.join(" or ")}, got ${variantOption}`);
  }
  const effortOption = readOption(args, "--effort") ?? "none";
  const effort = REASONING_EFFORTS.find((name) => name === effortOption);
  if (!effort) {
    throw new Error(`--effort must be ${REASONING_EFFORTS.join(", ")}, got ${effortOption}`);
  }
  const outFile = readOption(args, "--out");
  if (outFile === "") throw new Error("--out needs a file path");
  return {
    approved: args.includes("--yes"),
    maxCost,
    models:
      readOption(args, "--models")
        ?.split(",")
        .map((model) => model.trim())
        .filter(Boolean) ?? DEFAULT_MODELS,
    tasks: readOption(args, "--tasks")
      ?.split(",")
      .map((label) => label.trim()),
    mode,
    variant,
    effort,
    outFile,
  };
}

export function costForTokens(
  model: string,
  promptTokens: number,
  completionTokens: number
): number {
  const pricing = getModelPricing(model);
  return promptTokens * pricing.input + completionTokens * pricing.output;
}

export function withReasoningAllowance<T extends { maxTokens: number }>(
  prompt: T,
  effort: ReasoningEffort
): T {
  if (effort === "none") return prompt;
  return { ...prompt, maxTokens: prompt.maxTokens + REASONING_TOKEN_ALLOWANCE };
}

export function estimateInputTokens(system: string, user: string): number {
  return Math.ceil((system.length + user.length) / 4);
}

export function exceedsCostCap(
  model: string,
  task: { system: string; user: string; maxTokens: number },
  spent: number,
  maxCost: number
): boolean {
  const projected = costForTokens(
    model,
    estimateInputTokens(task.system, task.user),
    task.maxTokens
  );
  return spent + projected > maxCost;
}

export interface BakeoffPrompt {
  system: string;
  user: string;
  maxTokens: number;
}

export interface BakeoffUsage {
  cost: number;
  promptTokens: number;
  completionTokens: number;
}

export interface BakeoffResponse extends BakeoffUsage {
  data: object;
  finishReason: string | null;
}

export class ModelCallError extends Error {
  constructor(
    message: string,
    public usage: BakeoffUsage = { cost: 0, promptTokens: 0, completionTokens: 0 }
  ) {
    super(message);
    this.name = "ModelCallError";
  }
}

export interface CorrectedGeneration extends BakeoffUsage {
  data: object;
  violations: string[];
  corrected: boolean;
  firstViolations: string[];
}

function addUsage(first: BakeoffUsage, second: BakeoffUsage): BakeoffUsage {
  return {
    cost: first.cost + second.cost,
    promptTokens: first.promptTokens + second.promptTokens,
    completionTokens: first.completionTokens + second.completionTokens,
  };
}

export async function generateWithCorrection(
  prompt: BakeoffPrompt,
  validate: (data: object) => ContentValidationResult,
  call: (prompt: BakeoffPrompt) => Promise<BakeoffResponse>,
  canAfford: (prompt: BakeoffPrompt, spent: number) => boolean
): Promise<CorrectedGeneration> {
  const first = await call(prompt);
  const firstViolations = validate(first.data).violations;
  const uncorrected = {
    cost: first.cost,
    promptTokens: first.promptTokens,
    completionTokens: first.completionTokens,
    data: first.data,
    violations: firstViolations,
    corrected: false,
    firstViolations,
  };
  if (!firstViolations.length) return uncorrected;

  const correctionPrompt = buildShapeCorrectionPrompt(prompt, firstViolations);
  if (!canAfford(correctionPrompt, first.cost)) return uncorrected;
  try {
    const second = await call(correctionPrompt);
    return {
      ...addUsage(first, second),
      data: second.data,
      violations: validate(second.data).violations,
      corrected: true,
      firstViolations,
    };
  } catch (error) {
    if (!(error instanceof ModelCallError)) throw error;
    return {
      ...uncorrected,
      ...addUsage(first, error.usage),
      violations: [...firstViolations, `Correction call failed: ${error.message}`],
      corrected: true,
    };
  }
}
