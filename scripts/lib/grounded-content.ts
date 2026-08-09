import { z } from "zod";
import { RoleCallError, type StructuredRoleCall } from "./ai-model-policy";
import {
  contentAuditResponseSchema,
  factReferenceSchema,
  type ContentAuditResponse,
} from "./ai-response-schemas";
import { verifiedPackageFactSchema, type VerifiedPackageFact } from "./package-facts";
import { assertPromptBlocksFit, PromptBlockTooLargeError } from "./prompts";

export type { factReferenceSchema, contentAuditResponseSchema } from "./ai-response-schemas";
export type { ContentAuditResponse } from "./ai-response-schemas";

export const MAX_CONTENT_BYTES = 30_000;

export type ContentFailureCode =
  | "missing_verified_facts"
  | "prompt_block_exceeded"
  | "content_schema_invalid"
  | "content_shape_invalid"
  | "metric_validation_failed"
  | "fact_reference_invalid"
  | "content_audit_incomplete"
  | "content_unsupported"
  | "content_budget_exceeded"
  | "content_transport_error";

export interface PromptConfig {
  system: string;
  buildUserPrompt(input: unknown): string;
  buildCorrectionPrompt(input: unknown, violations: string[]): string;
}

export interface ContentValidationResult {
  valid: boolean;
  violations: string[];
}

export interface ContentWriterAdapter {
  write<T>(input: {
    prompt: PromptConfig;
    payload: unknown;
    schema: z.ZodType<T>;
  }): Promise<StructuredRoleCall<T>>;
}

export interface ContentAuditAdapter {
  audit(input: {
    content: unknown;
    factsByPackage: Map<string, VerifiedPackageFact[]>;
    metrics: unknown;
    requiredPaths: string[];
    editorialContext?: string;
  }): Promise<StructuredRoleCall<ContentAuditResponse>>;
}

export interface GroundedContentUsage {
  calls: number;
  tokens: number;
  cost: number;
  corrections: number;
}

export interface ContentFailureDetail {
  role: string;
  model: string | null;
  item: string;
  violations: string[];
}

export type GroundedContentResult<T> =
  | {
      ok: true;
      content: T;
      model: string;
      usage: GroundedContentUsage;
    }
  | {
      ok: false;
      code: ContentFailureCode;
      usage: GroundedContentUsage;
      role: string;
      model: string | null;
      item: string;
      violations: string[];
    };

export interface GenerateGroundedContentInput<TInput, TOutput> {
  kind: "comparison" | "package" | "category";
  prompt: PromptConfig;
  factsByPackage: Map<string, VerifiedPackageFact[]>;
  metrics: unknown;
  editorialContext?: string;
  itemId?: string;
  inputSchema: z.ZodType<TInput>;
  outputSchema: z.ZodType<TOutput>;
  requiredAuditPaths: (content: TOutput) => string[];
  validateShape: (content: TInput) => ContentValidationResult;
  validateMetrics?: (content: TOutput) => ContentValidationResult;
  write: ContentWriterAdapter;
  audit: ContentAuditAdapter;
  persist?: (content: TOutput, model: string) => Promise<void> | void;
}

function failureCodeForCallError(error: unknown): ContentFailureCode {
  if (error instanceof RoleCallError && error.code === "schema_invalid") {
    return "content_schema_invalid";
  }
  if (error instanceof RoleCallError && error.code === "budget_exceeded") {
    return "content_budget_exceeded";
  }
  return "content_transport_error";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function buildWriterPayload(
  kind: "comparison" | "package" | "category",
  factsByPackage: Map<string, VerifiedPackageFact[]>,
  metrics: unknown,
  editorialContext?: string
): unknown {
  const facts: Record<string, VerifiedPackageFact[]> = {};
  for (const [packageName, packageFacts] of factsByPackage) {
    facts[packageName] = packageFacts;
  }
  return { kind, packageNames: [...factsByPackage.keys()], facts, metrics, editorialContext };
}

function withCorrection(original: PromptConfig, violations: string[]): PromptConfig {
  return {
    system: original.system,
    buildUserPrompt: (input) => original.buildCorrectionPrompt(input, [...new Set(violations)]),
    buildCorrectionPrompt: (input) =>
      original.buildCorrectionPrompt(input, [...new Set(violations)]),
  };
}

function formatSchemaViolations(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
    return `${path}${issue.message}`;
  });
}

function requiredPackageForPath(
  kind: "comparison" | "package" | "category",
  path: string,
  packageKeys: string[]
): string | null {
  if (kind !== "comparison" || path === "verdict") return null;
  const side = /^criteria\..+\.(a|b)$/u.exec(path)?.[1];
  if (!side) return null;
  return side === "a" ? packageKeys[0]! : packageKeys[1]!;
}

function factReferenceViolations(input: {
  factIds: string[];
  path: string;
  factPackageByName: Map<string, string>;
  allowedPackages: Set<string>;
  kind: "comparison" | "package" | "category";
  packageKeys: string[];
}): string[] {
  const requiredPackage = requiredPackageForPath(input.kind, input.path, input.packageKeys);
  const violations: string[] = [];
  for (const factId of input.factIds) {
    const packageName = input.factPackageByName.get(factId);
    if (!packageName) {
      violations.push(`Unknown fact identifier ${factId} in path ${input.path}`);
    } else if (!input.allowedPackages.has(packageName)) {
      violations.push(
        `Fact ${factId} belongs to ${packageName}, which is not a participant in this ${input.kind} content`
      );
    } else if (requiredPackage && packageName !== requiredPackage) {
      violations.push(
        `Fact ${factId} belongs to ${packageName}, but path ${input.path} requires facts from ${requiredPackage}`
      );
    }
  }
  return violations;
}

function validateFactReferences(
  data: unknown,
  factsByPackage: Map<string, VerifiedPackageFact[]>,
  kind: "comparison" | "package" | "category",
  requiredPaths: string[]
): { valid: boolean; violations: string[] } {
  if (!isRecord(data) || !("factReferences" in data)) {
    return { valid: false, violations: ["factReferences are required"] };
  }
  const parsed = z.array(factReferenceSchema).safeParse(data.factReferences);
  if (!parsed.success || parsed.data.length === 0) {
    return { valid: false, violations: ["factReferences are malformed or empty"] };
  }

  const factPackageByName = new Map<string, string>();
  for (const packageFacts of factsByPackage.values()) {
    for (const fact of packageFacts) factPackageByName.set(fact.id, fact.packageName);
  }
  const packageKeys = [...factsByPackage.keys()];
  const allowedPackages = kind === "package" ? new Set([packageKeys[0]]) : new Set(packageKeys);

  const violations: string[] = [];
  for (const reference of parsed.data) {
    violations.push(
      ...factReferenceViolations({
        factIds: reference.factIds,
        path: reference.path,
        factPackageByName,
        allowedPackages,
        kind,
        packageKeys,
      })
    );
  }

  const coveredPaths = new Set(parsed.data.map((reference) => reference.path));
  for (const path of requiredPaths) {
    if (!coveredPaths.has(path)) {
      violations.push(`factReferences must cover required public path ${path}`);
    }
  }
  for (const path of coveredPaths) {
    if (!requiredPaths.includes(path)) {
      violations.push(`factReferences cover unknown path ${path}`);
    }
  }
  return { valid: violations.length === 0, violations };
}

function validateAuditCoverage(
  response: ContentAuditResponse,
  requiredPaths: string[],
  factsByPackage: Map<string, VerifiedPackageFact[]>,
  kind: "comparison" | "package" | "category"
): { valid: boolean; violations: string[] } {
  const seen = new Map<string, number>();
  for (const assessment of response.assessments) {
    seen.set(assessment.path, (seen.get(assessment.path) ?? 0) + 1);
  }

  const factPackageByName = new Map<string, string>();
  for (const packageFacts of factsByPackage.values()) {
    for (const fact of packageFacts) factPackageByName.set(fact.id, fact.packageName);
  }
  const packageKeys = [...factsByPackage.keys()];
  const allowedPackages = kind === "package" ? new Set([packageKeys[0]]) : new Set(packageKeys);

  const violations: string[] = [];
  for (const assessment of response.assessments) {
    violations.push(
      ...factReferenceViolations({
        factIds: assessment.factIds,
        path: assessment.path,
        factPackageByName,
        allowedPackages,
        kind,
        packageKeys,
      })
    );
  }
  for (const path of requiredPaths) {
    const count = seen.get(path) ?? 0;
    if (count === 0) violations.push(`Auditor did not assess required path ${path}`);
    else if (count > 1) violations.push(`Auditor assessed path ${path} more than once`);
  }
  for (const [path, count] of seen) {
    if (!requiredPaths.includes(path)) {
      violations.push(`Auditor assessed unknown path ${path}`);
    } else if (count > 1) {
      violations.push(`Auditor assessed path ${path} more than once`);
    }
  }
  return { valid: violations.length === 0, violations };
}

function auditViolations(response: ContentAuditResponse): string[] {
  const violations: string[] = [];
  for (const assessment of response.assessments) {
    if (!assessment.supported || assessment.violationClass !== "supported") {
      violations.push(`${assessment.path} ${assessment.violationClass}: ${assessment.explanation}`);
    }
  }
  return violations;
}

type WriteOutcome<TOutput> =
  | { ok: true; data: TOutput }
  | { ok: false; code: ContentFailureCode | null; violations?: string[] };

export async function generateGroundedContent<TInput, TOutput>({
  kind,
  prompt,
  factsByPackage,
  metrics,
  editorialContext,
  inputSchema,
  outputSchema,
  requiredAuditPaths,
  validateShape,
  validateMetrics,
  itemId,
  write,
  audit,
  persist,
}: GenerateGroundedContentInput<TInput, TOutput>): Promise<GroundedContentResult<TOutput>> {
  const usage: GroundedContentUsage = { calls: 0, tokens: 0, cost: 0, corrections: 0 };
  const item = itemId ?? "unknown";
  let lastModel = "";

  const addCall = (call: StructuredRoleCall<unknown>): void => {
    usage.calls += 1;
    usage.tokens += call.usage.promptTokens + call.usage.completionTokens;
    usage.cost += call.usage.cost;
  };

  const addFailedCall = (error: unknown): void => {
    usage.calls += 1;
    if (error instanceof RoleCallError) {
      usage.tokens += (error.usage?.promptTokens ?? 0) + (error.usage?.completionTokens ?? 0);
      usage.cost += error.cost;
      if (error.requestedModel) lastModel = error.requestedModel;
    }
  };

  const fail = (
    code: ContentFailureCode,
    role: string,
    violations: string[] = [],
    model: string | null = null
  ): GroundedContentResult<TOutput> => ({
    ok: false,
    code,
    usage,
    role,
    model: model ?? (lastModel || null),
    item,
    violations: violations.slice(0, 10),
  });

  if (factsByPackage.size === 0) {
    return fail("missing_verified_facts", "local", ["Verified facts are required"]);
  }
  for (const packageFacts of factsByPackage.values()) {
    if (verifiedPackageFactSchema.array().min(1).safeParse(packageFacts).success === false) {
      return fail("missing_verified_facts", "local", ["Verified facts are malformed"]);
    }
  }

  const payload = buildWriterPayload(kind, factsByPackage, metrics, editorialContext);
  try {
    assertPromptBlocksFit({
      facts: Object.fromEntries(factsByPackage),
      metrics,
      editorialContext,
    });
  } catch (error) {
    if (error instanceof PromptBlockTooLargeError) {
      return fail("prompt_block_exceeded", "local", [error.message]);
    }
    throw error;
  }
  let activePrompt = prompt;

  const localFailure = (code: ContentFailureCode, violations: string[]): WriteOutcome<TOutput> => {
    if (usage.corrections >= 1) return { ok: false, code, violations };
    usage.corrections += 1;
    activePrompt = withCorrection(prompt, violations);
    return { ok: false, code: null };
  };

  const writeOnce = async (): Promise<WriteOutcome<TOutput>> => {
    let call: StructuredRoleCall<TInput>;
    try {
      call = await write.write({ prompt: activePrompt, payload, schema: inputSchema });
      addCall(call);
    } catch (error) {
      addFailedCall(error);
      return { ok: false, code: failureCodeForCallError(error) };
    }
    lastModel = call.model;

    const inputResult = inputSchema.safeParse(call.data);
    if (!inputResult.success) {
      return localFailure("content_schema_invalid", formatSchemaViolations(inputResult.error));
    }

    const shapeResult = validateShape(inputResult.data);
    if (!shapeResult.valid) {
      return localFailure("content_shape_invalid", shapeResult.violations);
    }

    const outputResult = outputSchema.safeParse(call.data);
    if (!outputResult.success) {
      return localFailure("content_schema_invalid", formatSchemaViolations(outputResult.error));
    }

    const publicContent = (() => {
      const record = outputResult.data as Record<string, unknown>;
      const { factReferences: _factReferences, ...publicFields } = record;
      return publicFields;
    })();
    const contentBytes = Buffer.byteLength(JSON.stringify(publicContent), "utf8");
    if (contentBytes > MAX_CONTENT_BYTES) {
      return localFailure("content_schema_invalid", [
        `content exceeds the byte size limit of ${MAX_CONTENT_BYTES}`,
      ]);
    }

    if (validateMetrics) {
      const metricResult = validateMetrics(outputResult.data);
      if (!metricResult.valid) {
        return localFailure("metric_validation_failed", metricResult.violations);
      }
    }

    const referenceResult = validateFactReferences(
      outputResult.data,
      factsByPackage,
      kind,
      requiredAuditPaths(outputResult.data)
    );
    if (!referenceResult.valid) {
      return { ok: false, code: "fact_reference_invalid", violations: referenceResult.violations };
    }

    return { ok: true, data: outputResult.data };
  };

  let contentOutcome = await writeOnce();
  while (!contentOutcome.ok && contentOutcome.code === null) {
    contentOutcome = await writeOnce();
  }
  if (!contentOutcome.ok) {
    const code = contentOutcome.code ?? "content_unsupported";
    const violations =
      "violations" in contentOutcome && Array.isArray(contentOutcome.violations)
        ? (contentOutcome.violations as string[])
        : [];
    return fail(code, "content_writer", violations);
  }
  let contentResult = contentOutcome.data;

  const requiredPaths = requiredAuditPaths(contentResult);

  while (true) {
    let auditCall: StructuredRoleCall<ContentAuditResponse>;
    try {
      auditCall = await audit.audit({
        content: contentResult,
        factsByPackage,
        metrics,
        requiredPaths,
        editorialContext,
      });
      addCall(auditCall);
    } catch (error) {
      addFailedCall(error);
      return fail(failureCodeForCallError(error), "content_auditor", [], null);
    }

    const parsedAudit = contentAuditResponseSchema.safeParse(auditCall.data);
    if (!parsedAudit.success) {
      if (usage.corrections >= 1)
        return fail("content_schema_invalid", "content_auditor", [], auditCall.model);
      usage.corrections += 1;
      activePrompt = withCorrection(prompt, ["audit response schema invalid"]);
    } else {
      const coverage = validateAuditCoverage(parsedAudit.data, requiredPaths, factsByPackage, kind);
      const unsupported = auditViolations(parsedAudit.data);
      const violations = [...coverage.violations, ...unsupported];
      if (violations.length === 0) {
        await persist?.(contentResult, lastModel);
        return { ok: true, content: contentResult, model: lastModel, usage };
      }
      if (usage.corrections >= 1) {
        const code =
          coverage.violations.length > 0 ? "content_audit_incomplete" : "content_unsupported";
        return fail(code, "content_auditor", violations, auditCall.model);
      }
      usage.corrections += 1;
      activePrompt = withCorrection(prompt, violations);
    }

    const corrected = await writeOnce();
    if (!corrected.ok) {
      return fail(corrected.code ?? "content_unsupported", "content_writer");
    }
    contentResult = corrected.data;
  }
}
