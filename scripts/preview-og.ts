import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { renderOgImage } from "../src/lib/og";
import {
  comparisonOg,
  packageOg,
  categoryOg,
  defaultOg,
  staticPageOg,
} from "../src/lib/og-templates";

const OUT = join(process.cwd(), ".og-preview");

async function render(name: string, element: React.ReactNode) {
  const png = await renderOgImage(element);
  const out = join(OUT, `${name}.png`);
  writeFileSync(out, new Uint8Array(png));
  console.log(`  ✓ ${out} (${(png.length / 1024).toFixed(1)} KB)`);
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  console.log("Rendering OG previews...");

  await render(
    "default",
    defaultOg({ totalPackages: 205, totalComparisons: 478, totalCategories: 45 })
  );

  await render(
    "static-comparisons",
    staticPageOg({
      section: "all comparisons",
      title: "All npm package comparisons",
      description:
        "Browse side-by-side package decisions across categories, backed by npm downloads, GitHub activity, bundle data, and AI verdicts.",
      stats: [
        { label: "Comparisons", value: "572" },
        { label: "Categories", value: "45" },
      ],
    })
  );

  await render(
    "static-packages",
    staticPageOg({
      section: "all packages",
      title: "All npm packages",
      description:
        "Scan curated npm packages by category with weekly downloads, bundle size, GitHub signals, and package-level insights.",
      stats: [
        { label: "Packages", value: "225" },
        { label: "Categories", value: "45" },
      ],
    })
  );

  await render(
    "static-about",
    staticPageOg({
      section: "methodology",
      title: "About devpick",
      description:
        "A data-driven package comparison system using npm registry data, GitHub activity, local bundle analysis, and grounded AI summaries.",
      stats: [
        { label: "Packages", value: "225" },
        { label: "Comparisons", value: "572" },
        { label: "Categories", value: "45" },
      ],
    })
  );

  await render(
    "comparison",
    comparisonOg({
      pkgAName: "redux",
      pkgBName: "zustand",
      categoryName: "State management",
      statsA: [
        { label: "Downloads/wk", value: "11.2M", raw: 11_200_000 },
        { label: "Stars", value: "61.0K", raw: 61_000 },
        { label: "Gzip", value: "1.6 KB", raw: 1_600 },
      ],
      statsB: [
        { label: "Downloads/wk", value: "5.4M", raw: 5_400_000 },
        { label: "Stars", value: "49.5K", raw: 49_500 },
        { label: "Gzip", value: "1.1 KB", raw: 1_100 },
      ],
    })
  );

  await render(
    "package",
    packageOg({
      name: "redux",
      description: "Predictable state container for JavaScript apps",
      categoryName: "State management",
      stats: [
        { label: "Downloads/wk", value: "11.2M" },
        { label: "Stars", value: "61.0K" },
        { label: "Gzip", value: "1.6 KB" },
        { label: "Version", value: "5.0.1" },
      ],
    })
  );

  await render(
    "category",
    categoryOg({
      name: "State Management",
      packageCount: 9,
      comparisonCount: 36,
      description:
        "State management packages address the challenge of managing application data across different components in complex frontend applications. Solutions often involve centralized stores, immutable data structures, or reactive primitives to ensure predictable data flow and updates.",
    })
  );

  console.log(`\nDone. Open ${OUT}/ in Finder to inspect.`);
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
