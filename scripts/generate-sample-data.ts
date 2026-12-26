import "dotenv/config";
import { writeFileSync } from "node:fs";
import { getBuildData } from "../src/lib/build-data";

const CATEGORY = "state-management";
const EDGE_CASES = [
  "@dnd-kit/core",
  "chart.js",
  "prosemirror-state",
  "quill",
  "react-beautiful-dnd",
  "recharts",
];
const PACKAGE_WITHOUT_STATS = "quill";

async function main() {
  const data = await getBuildData();
  const category = data.categories.find(({ slug }) => slug === CATEGORY);
  const packages = data.packages.filter(
    ({ id, name }) =>
      EDGE_CASES.includes(name) ||
      data.packageCategories.some((pc) => pc.packageId === id && pc.categoryId === category?.id)
  );
  const ids = new Set<number | null>(packages.map(({ id }) => id));
  const missingId = packages.find(({ name }) => name === PACKAGE_WITHOUT_STATS)?.id;
  const isIncluded = ({ packageId }: { packageId: number | null }) => ids.has(packageId);
  const hasStats = (row: { packageId: number | null }) =>
    isIncluded(row) && row.packageId !== missingId;
  const packageCategories = data.packageCategories.filter(isIncluded);

  const sample: typeof data = {
    packages,
    githubStats: data.githubStats.filter(hasStats),
    bundleStats: data.bundleStats.filter(hasStats),
    packageAiContent: data.packageAiContent.filter(hasStats),
    categories: data.categories.filter(({ id }) =>
      packageCategories.some(({ categoryId }) => categoryId === id)
    ),
    packageCategories,
    comparisons: data.comparisons.filter(
      ({ packageAId, packageBId }) => ids.has(packageAId) && ids.has(packageBId)
    ),
    weeklyDownloads: data.weeklyDownloads.filter(isIncluded),
    monthlyDownloads: data.monthlyDownloads.filter(isIncluded),
  };

  writeFileSync("data/sample-data.json", `${JSON.stringify(sample, null, 1)}\n`);
  for (const [name, rows] of Object.entries(sample)) console.log(`${name}: ${rows.length}`);
}

main().catch((err) => {
  console.error("generate-sample-data failed:", err);
  process.exit(1);
});
