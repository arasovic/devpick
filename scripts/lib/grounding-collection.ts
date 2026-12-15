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
  ["aws-amplify", ["insufficient_readme"]],
  ["d3", ["insufficient_readme"]],
  ["lerna", ["insufficient_readme"]],
  ["nx", ["http_404"]],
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

  return decodeUtf8Chunks(chunks);
}

function decodeUtf8Chunks(chunks: Uint8Array[]): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
  } catch {
    throw new GroundingCollectionError("response_invalid_utf8");
  }
}

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const COLON = 0x3a;
const COMMA = 0x2c;
const OPEN_BRACE = 0x7b;
const OPEN_BRACKET = 0x5b;
const CLOSE_BRACE = 0x7d;
const CLOSE_BRACKET = 0x5d;

export async function readTopLevelJsonField(
  response: Response,
  field: string,
  maxFieldBytes = MAX_GROUNDING_RESPONSE_BYTES
): Promise<Record<string, unknown>> {
  if (!response.body) throw new SyntaxError("Unexpected end of JSON input");

  const fieldBytes = new TextEncoder().encode(field);
  const reader = response.body.getReader();
  let depth = 0;
  let closedTopLevel = false;
  let inString = false;
  let escaped = false;
  let expectingKey = false;
  let keyBytes: number[] | null = null;
  let lastKeyMatches = false;
  let capture: Uint8Array[] | null = null;
  let captureBytes = 0;
  let captured: Uint8Array[] | null = null;

  const appendCapture = (slice: Uint8Array) => {
    if (!capture || slice.byteLength === 0) return;
    captureBytes += slice.byteLength;
    if (captureBytes > maxFieldBytes) throw new GroundingCollectionError("response_too_large");
    capture.push(slice);
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      let captureStart = 0;
      for (let index = 0; index < value.byteLength; index++) {
        const byte = value[index];
        if (inString) {
          if (escaped) escaped = false;
          else if (byte === BACKSLASH) escaped = true;
          else if (byte === QUOTE) {
            inString = false;
            if (keyBytes) {
              lastKeyMatches =
                keyBytes.length === fieldBytes.length &&
                keyBytes.every((keyByte, keyIndex) => keyByte === fieldBytes[keyIndex]);
              keyBytes = null;
            }
          } else if (keyBytes && keyBytes.length <= fieldBytes.length) keyBytes.push(byte);
          continue;
        }
        if (byte === QUOTE) {
          inString = true;
          if (depth === 1 && expectingKey) keyBytes = [];
        } else if (byte === OPEN_BRACE || byte === OPEN_BRACKET) {
          depth++;
          if (depth === 1) expectingKey = true;
        } else if (
          byte === CLOSE_BRACE ||
          byte === CLOSE_BRACKET ||
          (byte === COMMA && depth === 1)
        ) {
          if (byte !== COMMA) depth--;
          if (depth < 0) throw new SyntaxError("Unexpected token in JSON");
          if (depth === 0) closedTopLevel = true;
          if (capture && (byte === COMMA || depth === 0)) {
            appendCapture(value.subarray(captureStart, index));
            captured = capture;
            capture = null;
          }
          if (byte === COMMA) expectingKey = true;
        } else if (byte === COLON && depth === 1 && expectingKey) {
          expectingKey = false;
          if (lastKeyMatches) {
            capture = [];
            captureBytes = 0;
            captureStart = index + 1;
          }
        }
      }
      appendCapture(value.subarray(captureStart));
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }

  if (depth !== 0 || !closedTopLevel) throw new SyntaxError("Unexpected end of JSON input");
  return captured ? { [field]: JSON.parse(decodeUtf8Chunks(captured)) } : {};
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
