const DEFAULT_MAX_COST = 0.25;
const MAX_ALLOWED_COST = 2.0;
const DEFAULT_MODELS = ["google/gemini-2.5-flash-lite", "openai/gpt-5.6-luna"];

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
}

function readOption(args: string[], name: string): string | undefined {
  return args.find((arg) => arg.startsWith(`${name}=`))?.split("=")[1];
}

export function parseModelBakeoffOptions(args: string[]): ModelBakeoffOptions {
  const maxCost = Number(readOption(args, "--max-cost") ?? DEFAULT_MAX_COST);
  if (!Number.isFinite(maxCost) || maxCost <= 0 || maxCost > MAX_ALLOWED_COST) {
    throw new Error(`--max-cost must be >0 and <=${MAX_ALLOWED_COST.toFixed(2)}`);
  }
  const mode = readOption(args, "--mode") ?? "legacy";
  if (mode !== "legacy" && mode !== "classification") {
    throw new Error(`--mode must be legacy or classification, got ${mode}`);
  }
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
