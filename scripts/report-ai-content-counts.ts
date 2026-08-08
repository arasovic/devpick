import { fileURLToPath } from "node:url";
import { packages, comparisons, packageAiContent, categories } from "../src/lib/schema";
import { writeStepSummary } from "./lib/step-summary";

async function main(): Promise<void> {
  const label = process.argv[2] ?? "counts";
  const { db, warmupDb } = await import("./lib/db");
  await warmupDb();
  const [packageRows, comparisonRows, categoryRows, contentRows] = await Promise.all([
    db.select({ id: packages.id }).from(packages),
    db.select({ id: comparisons.id }).from(comparisons),
    db.select({ id: categories.id }).from(categories),
    db.select({ id: packageAiContent.id }).from(packageAiContent),
  ]);
  const report = [
    `- ${label} packages: ${packageRows.length}`,
    `- ${label} comparisons: ${comparisonRows.length}`,
    `- ${label} categories: ${categoryRows.length}`,
    `- ${label} package AI content rows: ${contentRows.length}`,
  ].join("\n");
  console.log(report);
  writeStepSummary(`## ${label}\n${report}`);
}

const isEntrypoint = fileURLToPath(import.meta.url) === process.argv[1];
if (isEntrypoint) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
