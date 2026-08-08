import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { packages, comparisons, packageAiContent, categories } from "../src/lib/schema";
import { writeStepSummary } from "./lib/step-summary";

export interface ContentSnapshotRow {
  id: number;
  hash: string;
}

export interface ContentSnapshot {
  packages: number;
  comparisons: ContentSnapshotRow[];
  categories: ContentSnapshotRow[];
  aiContent: ContentSnapshotRow[];
}

export function contentHash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function computeContentDiff(
  before: ContentSnapshot,
  after: ContentSnapshot
): Record<string, { added: number; changed: number; unchanged: number; removed: number }> {
  const diffFor = (
    beforeRows: ContentSnapshotRow[],
    afterRows: ContentSnapshotRow[]
  ): { added: number; changed: number; unchanged: number; removed: number } => {
    const beforeById = new Map(beforeRows.map((row) => [row.id, row.hash]));
    const afterById = new Map(afterRows.map((row) => [row.id, row.hash]));
    let added = 0;
    let changed = 0;
    let unchanged = 0;
    let removed = 0;
    for (const [id, hash] of afterById) {
      const beforeHash = beforeById.get(id);
      if (beforeHash === undefined) added += 1;
      else if (beforeHash === hash) unchanged += 1;
      else changed += 1;
    }
    for (const [id] of beforeById) {
      if (!afterById.has(id)) removed += 1;
    }
    return { added, changed, unchanged, removed };
  };

  return {
    packages: { added: 0, changed: 0, unchanged: 0, removed: 0 },
    comparisons: diffFor(before.comparisons, after.comparisons),
    categories: diffFor(before.categories, after.categories),
    aiContent: diffFor(before.aiContent, after.aiContent),
  };
}

function renderSnapshot(snapshot: ContentSnapshot): string {
  return [
    `- packages: ${snapshot.packages}`,
    `- comparisons: ${snapshot.comparisons.length}`,
    `- categories: ${snapshot.categories.length}`,
    `- package AI content rows: ${snapshot.aiContent.length}`,
  ].join("\n");
}

function renderDiff(
  diff: Record<string, { added: number; changed: number; unchanged: number; removed: number }>
): string {
  return [
    `- comparisons: added ${diff.comparisons.added}, changed ${diff.comparisons.changed}, unchanged ${diff.comparisons.unchanged}, removed ${diff.comparisons.removed}`,
    `- categories: added ${diff.categories.added}, changed ${diff.categories.changed}, unchanged ${diff.categories.unchanged}, removed ${diff.categories.removed}`,
    `- package AI content: added ${diff.aiContent.added}, changed ${diff.aiContent.changed}, unchanged ${diff.aiContent.unchanged}, removed ${diff.aiContent.removed}`,
  ].join("\n");
}

async function main(): Promise<void> {
  const mode = process.argv[2] ?? "before";
  const snapshotPath = process.argv[3] ?? ".rollout-content-before.json";
  const { db, warmupDb } = await import("./lib/db");
  await warmupDb();

  const load = async (): Promise<ContentSnapshot> => {
    const [packageRows, comparisonRows, categoryRows, contentRows] = await Promise.all([
      db.select({ id: packages.id }).from(packages),
      db
        .select({
          id: comparisons.id,
          verdictText: comparisons.verdictText,
          comparisonData: comparisons.comparisonData,
        })
        .from(comparisons),
      db.select({ id: categories.id, description: categories.description }).from(categories),
      db
        .select({
          id: packageAiContent.id,
          summary: packageAiContent.summary,
          whenToUse: packageAiContent.whenToUse,
          whenNotToUse: packageAiContent.whenNotToUse,
        })
        .from(packageAiContent),
    ]);
    return {
      packages: packageRows.length,
      comparisons: comparisonRows.map((row) => ({
        id: row.id,
        hash: contentHash({ verdictText: row.verdictText, comparisonData: row.comparisonData }),
      })),
      categories: categoryRows.map((row) => ({
        id: row.id,
        hash: contentHash({ description: row.description }),
      })),
      aiContent: contentRows.map((row) => ({
        id: row.id,
        hash: contentHash({
          summary: row.summary,
          whenToUse: row.whenToUse,
          whenNotToUse: row.whenNotToUse,
        }),
      })),
    };
  };

  if (mode === "before") {
    const snapshot = await load();
    writeFileSync(snapshotPath, JSON.stringify(snapshot, null, 2));
    const report = renderSnapshot(snapshot);
    console.log(`before:\n${report}`);
    writeStepSummary(`## before\n${report}`);
    return;
  }
  if (mode === "after") {
    if (!existsSync(snapshotPath)) {
      console.error(`No before snapshot at ${snapshotPath}; cannot report a content diff`);
      process.exit(1);
    }
    const before = JSON.parse(readFileSync(snapshotPath, "utf8")) as ContentSnapshot;
    const after = await load();
    const diff = computeContentDiff(before, after);
    const report = renderDiff(diff);
    console.log(`after diff:\n${report}`);
    writeStepSummary(`## after diff\n${report}`);
    return;
  }
  throw new Error(`Unknown mode: ${mode}`);
}

const isEntrypoint = fileURLToPath(import.meta.url) === process.argv[1];
if (isEntrypoint) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
