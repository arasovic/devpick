import {
  GroundingSourceError,
  hashGroundingText,
  sanitizeGroundingText,
} from "./package-grounding";

export const MAX_GROUNDING_RESPONSE_BYTES = 5_000_000;

export class GroundingCollectionError extends Error {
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

export function shouldWarnGroundingUnavailable(
  snapshot: ExistingGroundingSnapshot | null | undefined,
  expectedVersion: string | null
): boolean {
  return !isCurrentGroundingSnapshot(snapshot, expectedVersion);
}

export function summarizeGroundingCoverage(
  targets: Array<{ id: number; latestVersion: string | null }>,
  snapshotsByPackageId: ReadonlyMap<number, ExistingGroundingSnapshot | null>
): { npm: number; github: number; missing: number } {
  let npm = 0;
  let github = 0;
  let missing = 0;
  for (const target of targets) {
    const snapshot = snapshotsByPackageId.get(target.id);
    if (!isCurrentGroundingSnapshot(snapshot, target.latestVersion)) {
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
  candidate: GroundingReadmeCandidate | null
): GroundingReadmeCandidate | null {
  if (!candidate) return null;
  try {
    const text = sanitizeGroundingText(candidate.text);
    return text ? { text, url: candidate.url } : null;
  } catch (error) {
    if (error instanceof GroundingSourceError) return null;
    throw error;
  }
}

export function prepareGroundingSnapshot({
  packageId,
  version,
  npmReadme,
  githubReadme,
  existing,
}: PrepareGroundingSnapshotInput): PreparedGroundingSnapshot | null {
  const npmCandidate = sanitizeCandidate(npmReadme);
  const githubCandidate = sanitizeCandidate(githubReadme);
  const selected = npmCandidate
    ? { ...npmCandidate, sourceKind: "npm_readme" as const }
    : existing?.sourceKind === "npm_readme" && existing.packageVersion === version
      ? null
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
