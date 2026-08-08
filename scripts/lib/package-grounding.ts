import { createHash } from "node:crypto";

export interface GroundingSource {
  packageName: string;
  kind: "npm_readme" | "github_readme" | "editorial_context";
  text: string;
  hash: string;
  url?: string | null;
}

export interface GroundedFact {
  packageName: string;
  claim: string;
  evidence: string;
}

function hashParts(kind: string, parts: unknown[]): string {
  return createHash("sha256")
    .update(JSON.stringify([kind, ...parts]))
    .digest("hex");
}

export function normalizeEvidenceText(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("en-US").replace(/\s+/g, " ").trim();
}

export function hashGroundingText(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function buildPackageFingerprint(sourceHash: string, editorialHash: string): string {
  return hashParts("package", [sourceHash, editorialHash]);
}

export function buildComparisonFingerprint(sourceHashes: string[], context: string): string {
  return hashParts("comparison", [[...sourceHashes].sort(), context]);
}

export function buildCategoryFingerprint(
  packages: Array<{ packageId: number; fingerprint: string }>,
  context: string
): string {
  const sortedPackages = [...packages].sort(
    (left, right) =>
      left.packageId - right.packageId || left.fingerprint.localeCompare(right.fingerprint)
  );
  return hashParts("category", [sortedPackages, context]);
}
