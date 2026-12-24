import { encodePackageName, fetchWithRetry } from "../api";
import { parseNpmPackageDates } from "../external-schemas";
import { emitWarningAnnotation } from "../step-summary";

const MAX_GROUNDING_RESPONSE_BYTES = 5_000_000;

class GroundingCollectionError extends Error {
  constructor(readonly code: "response_too_large" | "response_invalid_utf8") {
    super(code);
    this.name = "GroundingCollectionError";
  }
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

export async function fetchPackageDates(
  name: string,
  version: string
): Promise<{ firstPublished: Date; lastPublished: Date } | null> {
  const url = `https://registry.npmjs.org/${encodePackageName(name)}`;
  const res = await fetchWithRetry(url, {}, 3, 30_000);
  if (!res.ok) {
    emitWarningAnnotation(`npm publish dates failed: ${name} HTTP ${res.status}`);
    return null;
  }
  return parseNpmPackageDates(await readTopLevelJsonField(res, "time"), version);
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
