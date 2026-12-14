import {
  GroundingSourceError,
  hashGroundingText,
  sanitizeGroundingText,
} from "./package-grounding";
import { buildSourceSpans } from "./source-spans";
import type { packageGrounding } from "../../src/lib/schema";

const MAX_GROUNDING_RESPONSE_BYTES = 5_000_000;
const MIN_GROUNDING_TEXT_BYTES = 300;
const MIN_GROUNDING_NONTRIVIAL_SPANS = 3;

export const KNOWN_GROUNDING_GAPS: ReadonlyMap<string, readonly string[]> = new Map([
  ["@adonisjs/core", ["insufficient_readme"]],
  ["@angular/core", ["http_404"]],
  ["@builder.io/qwik", ["http_404"]],
  ["@mantine/core", ["insufficient_readme"]],
  ["@radix-ui/react-dialog", ["insufficient_readme"]],
  ["@remix-run/react", ["http_404"]],
  ["@rspack/core", ["insufficient_readme"]],
  ["@tanstack/react-form", ["insufficient_readme"]],
  ["@tanstack/react-router", ["insufficient_readme"]],
  ["@tosspayments/payment-widget-sdk", ["insufficient_readme"]],
  ["alpinejs", ["http_404"]],
  ["aws-amplify", ["insufficient_readme", "response_too_large"]],
  ["d3", ["insufficient_readme"]],
  ["lerna", ["insufficient_readme"]],
  ["nx", ["http_404", "response_too_large"]],
  ["react-router", ["insufficient_readme"]],
  ["shiki", ["insufficient_readme"]],
  ["vitest", ["insufficient_readme"]],
]);

export function isKnownGroundingGap(packageName: string, failureClass: string): boolean {
  return KNOWN_GROUNDING_GAPS.get(packageName)?.includes(failureClass) ?? false;
}

class GroundingCollectionError extends Error {
  constructor(readonly code: "response_too_large" | "response_invalid_utf8") {
    super(code);
    this.name = "GroundingCollectionError";
  }
}

export async function readBoundedResponse(
  response: Response,
  maxBytes = MAX_GROUNDING_RESPONSE_BYTES
): Promise<string> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new TypeError("maxBytes must be a non-negative safe integer");
  }

  const contentLength = response.headers.get("content-length");
  if (contentLength !== null) {
    const declaredBytes = Number(contentLength);
    if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
      throw new GroundingCollectionError("response_too_large");
    }
  }

  if (!response.body) return "";

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > maxBytes) {
        await reader.cancel();
        throw new GroundingCollectionError("response_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new GroundingCollectionError("response_invalid_utf8");
  }
}

export interface GroundingReadmeCandidate {
  text: string;
  url: string | null;
}

export interface ExistingGroundingSnapshot {
  packageVersion: string;
  sourceKind: "npm_readme" | "github_readme";
  sourceUrl: string | null;
  sourceText: string;
  sourceHash: string;
}

export interface PreparedGroundingSnapshot extends ExistingGroundingSnapshot {
  packageId: number;
  sourceText: string;
}

export function isCurrentGroundingSnapshot(
  snapshot: ExistingGroundingSnapshot | null | undefined,
  expectedVersion: string | null
): snapshot is ExistingGroundingSnapshot {
  return !!snapshot && !!expectedVersion && snapshot.packageVersion === expectedVersion;
}

export function isGroundingTextSufficient(input: {
  packageName: string;
  version: string;
  sourceKind: "npm_readme" | "github_readme";
  text: string;
}): boolean {
  if (Buffer.byteLength(input.text, "utf8") < MIN_GROUNDING_TEXT_BYTES) return false;
  const spans = buildSourceSpans({
    packageName: input.packageName,
    kind: input.sourceKind,
    text: input.text,
    hash: hashGroundingText(input.text),
  });
  return (
    spans.filter((span) => span.text.trim().length >= 40).length >= MIN_GROUNDING_NONTRIVIAL_SPANS
  );
}

export function isUsableCurrentGroundingSnapshot(
  snapshot: ExistingGroundingSnapshot | null | undefined,
  expectedVersion: string | null,
  packageName: string
): snapshot is ExistingGroundingSnapshot {
  return (
    isCurrentGroundingSnapshot(snapshot, expectedVersion) &&
    isGroundingTextSufficient({
      packageName,
      version: snapshot.packageVersion,
      sourceKind: snapshot.sourceKind,
      text: snapshot.sourceText,
    })
  );
}

export function shouldWarnGroundingUnavailable(
  snapshot: ExistingGroundingSnapshot | null | undefined,
  expectedVersion: string | null,
  packageName: string
): boolean {
  return !isUsableCurrentGroundingSnapshot(snapshot, expectedVersion, packageName);
}

export function summarizeGroundingCoverage(
  targets: Array<{ id: number; name: string; latestVersion: string | null }>,
  snapshotsByPackageId: ReadonlyMap<number, ExistingGroundingSnapshot | null>
): { npm: number; github: number; missing: number } {
  let npm = 0;
  let github = 0;
  let missing = 0;
  for (const target of targets) {
    const snapshot = snapshotsByPackageId.get(target.id);
    if (!isUsableCurrentGroundingSnapshot(snapshot, target.latestVersion, target.name)) {
      missing++;
    } else if (snapshot.sourceKind === "npm_readme") {
      npm++;
    } else {
      github++;
    }
  }
  return { npm, github, missing };
}

interface PrepareGroundingSnapshotInput {
  packageId: number;
  packageName: string;
  version: string;
  npmReadme: GroundingReadmeCandidate | null;
  githubReadme: GroundingReadmeCandidate | null;
  existing: ExistingGroundingSnapshot | null;
}

function sanitizeCandidate(
  candidate: GroundingReadmeCandidate | null,
  packageName: string,
  version: string,
  sourceKind: "npm_readme" | "github_readme"
): GroundingReadmeCandidate | null {
  if (!candidate) return null;
  try {
    const text = sanitizeGroundingText(candidate.text);
    return text && isGroundingTextSufficient({ packageName, version, sourceKind, text })
      ? { text, url: candidate.url }
      : null;
  } catch (error) {
    if (error instanceof GroundingSourceError) return null;
    throw error;
  }
}

export function isGroundingReadmeCandidateSufficient(input: {
  packageName: string;
  version: string;
  sourceKind: "npm_readme" | "github_readme";
  candidate: GroundingReadmeCandidate | null;
}): boolean {
  return (
    sanitizeCandidate(input.candidate, input.packageName, input.version, input.sourceKind) !== null
  );
}

export function prepareGroundingSnapshot({
  packageId,
  version,
  packageName,
  npmReadme,
  githubReadme,
  existing,
}: PrepareGroundingSnapshotInput): PreparedGroundingSnapshot | null {
  const npmCandidate = sanitizeCandidate(npmReadme, packageName, version, "npm_readme");
  const githubCandidate = sanitizeCandidate(githubReadme, packageName, version, "github_readme");
  const selected = npmCandidate
    ? { ...npmCandidate, sourceKind: "npm_readme" as const }
    : githubCandidate
      ? { ...githubCandidate, sourceKind: "github_readme" as const }
      : null;
  if (!selected) return null;

  const sourceHash = hashGroundingText(selected.text);
  if (
    existing?.packageVersion === version &&
    existing.sourceKind === selected.sourceKind &&
    existing.sourceUrl === selected.url &&
    existing.sourceHash === sourceHash
  ) {
    return null;
  }

  return {
    packageId,
    packageVersion: version,
    sourceKind: selected.sourceKind,
    sourceUrl: selected.url,
    sourceText: selected.text,
    sourceHash,
  };
}

export function toExistingGrounding(
  row: typeof packageGrounding.$inferSelect | undefined
): ExistingGroundingSnapshot | null {
  if (!row || (row.sourceKind !== "npm_readme" && row.sourceKind !== "github_readme")) return null;
  return {
    packageVersion: row.packageVersion,
    sourceKind: row.sourceKind,
    sourceUrl: row.sourceUrl,
    sourceText: row.sourceText,
    sourceHash: row.sourceHash,
  };
}

export function groundingFailureClass(error: unknown): string {
  if (error instanceof Error) {
    if (/^http_\d+$/u.test(error.message)) return error.message;
    if (error.message === "response_too_large") return "response_too_large";
    if (error.message === "invalid_repository_directory") return error.message;
    if (error.message === "insufficient_readme") return error.message;
    if (error instanceof SyntaxError) return "invalid_json";
    if (error.message.includes("schema invalid")) return "invalid_schema";
  }
  return "collection_failed";
}
