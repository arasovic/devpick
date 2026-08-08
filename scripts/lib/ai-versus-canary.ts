import { z } from "zod";
export {
  evaluateGenerationCheckpoint,
  validateCanaryIdentity,
  validateRslintIdentity,
} from "./ai-canary-evaluation";

export const CANARY_MODELS = ["x-ai/grok-4.3"] as const;
export const CANARY_PHASE = "phase_3_comparison_breadth" as const;

type CanaryModel = (typeof CANARY_MODELS)[number];
type ReasoningEffort = "low" | "medium" | "high";

export const CANARY_GENERATOR_CONFIGS: Record<CanaryModel, { reasoningEffort?: ReasoningEffort }> =
  {
    "x-ai/grok-4.3": { reasoningEffort: "medium" },
  };

export const CANARY_VERIFIER_CONFIG = {
  model: "anthropic/claude-haiku-4.5",
  reasoningEffort: null,
} as const;

export const CANARY_SAMPLES = [
  {
    slug: "ava-vs-cypress",
    packageA: "ava",
    packageB: "cypress",
  },
  {
    slug: "got-vs-superagent",
    packageA: "got",
    packageB: "superagent",
  },
  {
    slug: "jspdf-vs-pdfkit",
    packageA: "jspdf",
    packageB: "pdfkit",
  },
] as const;

export const MAX_CANARY_COST = 0.5;

const usageSchema = z.object({
  promptTokens: z.number().int().nonnegative(),
  completionTokens: z.number().int().nonnegative(),
});

const gateSchema = z.object({
  schema: z.boolean(),
  shape: z.boolean(),
  grounding: z.boolean(),
  identity: z.boolean(),
});

const sourceSummarySchema = z.object({
  packageName: z.string().min(1),
  packageVersion: z.string().min(1),
  kind: z.enum(["npm_readme", "github_readme"]),
  url: z.url(),
  hash: z.string().regex(/^[a-f0-9]{64}$/),
});

const canaryResultSchema = z.object({
  model: z.enum(CANARY_MODELS),
  reasoningEffort: z.enum(["low", "medium", "high"]).nullable(),
  slug: z.enum(CANARY_SAMPLES.map((sample) => sample.slug)),
  packageA: z.string().min(1),
  packageB: z.string().min(1),
  status: z.enum(["pass", "fail", "error", "skipped"]),
  pass: z.boolean(),
  projectedCost: z.number().nonnegative(),
  cost: z.number().nonnegative(),
  timeMs: z.number().int().nonnegative(),
  usage: usageSchema,
  gates: gateSchema,
  violations: z.array(z.string()),
  content: z.record(z.string(), z.unknown()).nullable(),
});

export const aiVersusCanaryReportSchema = z.object({
  phase: z.literal(CANARY_PHASE),
  runId: z.string().min(1),
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime(),
  maxCost: z.number().positive().max(MAX_CANARY_COST),
  spent: z.number().nonnegative().max(MAX_CANARY_COST),
  verifierModel: z.literal(CANARY_VERIFIER_CONFIG.model),
  verifierReasoningEffort: z.literal(CANARY_VERIFIER_CONFIG.reasoningEffort),
  costBasis: z
    .literal("conservative_pricing_table_estimate")
    .default("conservative_pricing_table_estimate"),
  decision: z.enum(["proceed_to_broader_bakeoff", "block_and_diagnose"]),
  sources: z.array(sourceSummarySchema),
  results: z.array(canaryResultSchema),
});

export type AiVersusCanaryReport = z.infer<typeof aiVersusCanaryReportSchema>;
export type AiVersusCanaryResult = z.infer<typeof canaryResultSchema>;
export type AiVersusCanarySourceSummary = z.infer<typeof sourceSummarySchema>;

export function buildCanaryRequestConfig(
  generatorModel: CanaryModel,
  role: "generator" | "verifier"
): { model: string; reasoning_effort?: ReasoningEffort } {
  const config =
    role === "generator"
      ? { model: generatorModel, ...CANARY_GENERATOR_CONFIGS[generatorModel] }
      : CANARY_VERIFIER_CONFIG;
  return {
    model: config.model,
    ...(config.reasoningEffort ? { reasoning_effort: config.reasoningEffort } : {}),
  };
}

export function describeCanaryRequest(
  generatorModel: CanaryModel,
  role: "generator" | "verifier"
): string {
  return `${role} response from ${buildCanaryRequestConfig(generatorModel, role).model}`;
}

export function parseCanaryOptions(args: string[]): { yes: boolean; maxCost: number } {
  const rawMaxCost = args.find((arg) => arg.startsWith("--max-cost="))?.split("=")[1];
  if (rawMaxCost === undefined || rawMaxCost === "") {
    throw new Error("--max-cost is required");
  }

  const maxCost = Number(rawMaxCost);
  if (!Number.isFinite(maxCost)) {
    throw new Error("--max-cost must be a finite number");
  }
  if (maxCost <= 0) {
    throw new Error("--max-cost must be greater than zero");
  }
  if (maxCost > MAX_CANARY_COST) {
    throw new Error(`--max-cost must not exceed $${MAX_CANARY_COST.toFixed(2)}`);
  }

  return { yes: args.includes("--yes"), maxCost };
}

export function assertCanaryBudget(input: {
  spent: number;
  projected: number;
  limit: number;
}): void {
  if (
    !Number.isFinite(input.spent) ||
    !Number.isFinite(input.projected) ||
    !Number.isFinite(input.limit) ||
    input.spent < 0 ||
    input.projected < 0 ||
    input.limit <= 0
  ) {
    throw new Error("Canary budget values must be finite and nonnegative");
  }
  if (input.spent + input.projected > input.limit) {
    throw new Error("Projected request cost would exceed the canary limit");
  }
}

export function buildCanaryReport(
  input: z.input<typeof aiVersusCanaryReportSchema>
): AiVersusCanaryReport {
  return aiVersusCanaryReportSchema.parse(input);
}

function tableCell(value: string): string {
  return value.replaceAll("|", "\\|").replaceAll("\n", " ");
}

export function renderCanaryMarkdown(input: AiVersusCanaryReport): string {
  const report = aiVersusCanaryReportSchema.parse(input);
  const passed = report.results.filter((result) => result.pass).length;
  const lines = [
    "# AI Versus Canary Result",
    "",
    `- Phase: \`${report.phase}\``,
    `- Run: \`${report.runId}\``,
    `- Decision: \`${report.decision}\``,
    `- Results: ${passed}/${report.results.length} passed`,
    `- Conservative estimated cost: $${report.spent.toFixed(4)} / $${report.maxCost.toFixed(4)}`,
    `- Verifier: ${report.verifierModel}${report.verifierReasoningEffort ? ` (${report.verifierReasoningEffort})` : ""}`,
    "",
    "## Results",
    "",
    "| Comparison | Model | Status | Schema | Shape | Grounding | Rslint identity | Cost |",
    "| --- | --- | --- | --- | --- | --- | --- | ---: |",
  ];

  for (const result of report.results) {
    lines.push(
      `| ${tableCell(result.slug)} | ${tableCell(`${result.model}${result.reasoningEffort ? ` (${result.reasoningEffort})` : ""}`)} | ${result.status} | ${result.gates.schema ? "pass" : "fail"} | ${result.gates.shape ? "pass" : "fail"} | ${result.gates.grounding ? "pass" : "fail"} | ${result.gates.identity ? "pass" : "fail"} | $${result.cost.toFixed(4)} |`
    );
  }

  lines.push("", "## Findings", "");
  for (const result of report.results) {
    lines.push(`### ${result.slug} · ${result.model}`, "");
    const verdict = typeof result.content?.verdict === "string" ? result.content.verdict : null;
    const criteria =
      typeof result.content?.criteria === "object" && result.content.criteria !== null
        ? Object.keys(result.content.criteria).length
        : 0;
    if (verdict) {
      const verdictWords = verdict.split(/\s+/u).filter(Boolean).length;
      lines.push(`- Verdict words: ${verdictWords}; criteria: ${criteria}`);
    } else {
      lines.push("- No valid generated comparison content.");
    }
    if (result.violations.length === 0) {
      lines.push("- No gate violations.");
    } else {
      for (const violation of result.violations) lines.push(`- ${violation}`);
    }
    lines.push("");
  }

  lines.push("## Sources", "");
  for (const source of report.sources) {
    lines.push(
      `- \`${source.packageName}@${source.packageVersion}\`: ${source.kind}, SHA-256 \`${source.hash}\`, ${source.url}`
    );
  }

  lines.push("", "This canary does not promote a model or authorize production rollout.", "");
  return lines.join("\n");
}
