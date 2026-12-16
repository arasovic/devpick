import { encodePackageName, fetchWithRetry } from "./api";
import { parseNpmPackageDates } from "./external-schemas";
import { readTopLevelJsonField } from "./grounding-collection";
import { emitWarningAnnotation } from "./step-summary";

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
