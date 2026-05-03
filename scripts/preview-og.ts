import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { renderOgImage } from "../src/lib/og";
import { comparisonOg, packageOg, categoryOg, defaultOg } from "../src/lib/og-templates";

const OUT = join(process.cwd(), "public/og-preview");

async function render(name: string, element: React.ReactNode) {
  const png = await renderOgImage(element);
  const out = join(OUT, `${name}.png`);
  writeFileSync(out, new Uint8Array(png));
  console.log(`  ✓ ${out} (${(png.length / 1024).toFixed(1)} KB)`);
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  console.log("Rendering OG previews...");

  await render("default", defaultOg({ totalPackages: 205, totalComparisons: 478 }));

  await render(
    "comparison",
    comparisonOg({
      pkgAName: "redux",
      pkgBName: "zustand",
      categoryName: "State management",
      statsA: [
        { label: "Downloads/wk", value: "11.2M" },
        { label: "Stars", value: "61.0K" },
        { label: "Gzip", value: "1.6 KB" },
      ],
      statsB: [
        { label: "Downloads/wk", value: "5.4M" },
        { label: "Stars", value: "49.5K" },
        { label: "Gzip", value: "1.1 KB" },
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
