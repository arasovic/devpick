import type { ComparisonCriterion } from "./types";

function isValidCriterion(value: unknown): value is ComparisonCriterion {
  if (value == null || typeof value !== "object") return false;
  const criterion = value as Record<string, unknown>;
  return typeof criterion.a === "string" && typeof criterion.b === "string";
}

export function extractCriteria(data: unknown): Record<string, ComparisonCriterion> | null {
  if (data == null || typeof data !== "object") return null;
  const obj = data as Record<string, unknown>;
  const raw =
    "criteria" in obj && typeof obj.criteria === "object" && obj.criteria != null
      ? (obj.criteria as Record<string, unknown>)
      : (data as Record<string, unknown>);
  const result: Record<string, ComparisonCriterion> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (isValidCriterion(value)) result[key] = { a: value.a, b: value.b };
  }
  return Object.keys(result).length > 0 ? result : null;
}
