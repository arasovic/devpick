import { buildShapeCorrectionPrompt, type ContentValidationResult } from "./ai-content-shape";
import { PROMPT_VARIANTS, type PromptVariant } from "./prompts";

const DEFAULT_MAX_COST = 0.25;
const MAX_ALLOWED_COST = 2.0;
const DEFAULT_MODELS = ["openai/gpt-6-luna"];
const VALUE_OPTIONS = ["--max-cost", "--models", "--tasks", "--mode", "--variant", "--out"];

const MODEL_PRICING: Record<string, { input: number; output: number }> = {
  "google/gemini-2.5-flash-lite": { input: 0.1, output: 0.4 },
  "openai/gpt-5.6-luna": { input: 0.2, output: 1.2 },
  "openai/gpt-6-luna": { input: 0.2, output: 1.0 },
  "anthropic/claude-haiku-5.5": { input: 0.11, output: 0.55 },
  "deepseek/deepseek-v4.1-flash": { input: 0.6, output: 2.4 },
};

export interface ModelBakeoffOptions {
  approved: boolean;
  maxCost: number;
  models: string[];
  tasks: string[] | undefined;
  mode: "legacy" | "classification";
  variant: PromptVariant;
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
    outFile,
  };
}

export function costForTokens(
  model: string,
  promptTokens: number,
  completionTokens: number
): number {
  const pricing = MODEL_PRICING[model];
  if (!pricing) throw new Error(`Missing bake-off pricing for ${model}`);
  return (promptTokens * pricing.input + completionTokens * pricing.output) / 1_000_000;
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
