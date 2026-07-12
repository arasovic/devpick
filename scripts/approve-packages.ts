import "dotenv/config";
import { readFileSync, writeFileSync, existsSync } from "fs";
import { resolve } from "path";
import { execSync, execFileSync } from "child_process";
import { filterCandidate, formatFilterReason } from "./lib/package-filter";
import { writeStepOutput, writeStepSummary, emitWarningAnnotation } from "./lib/step-summary";
import { parseApprovalOptions } from "./lib/approval-options";
import { runApprovalProduction } from "./lib/approval-production";
import { buildCandidateStatusUpdates } from "./lib/candidate-status-updates";
import { persistCandidateStatusUpdates } from "./lib/candidate-status-persistence";
import { MAX_PACKAGES_PER_CATEGORY } from "./lib/discovery-targeting";

interface CandidateEntry {
  name: string;
  description: string;
  suggestedCategory: string;
  weeklyDownloads: number;
  stars: number | null;
  npmPopularity: number;
  npmQuality: number;
  discoverySource: string;
  repositoryUrl: string | null;
  decision: string;
  categoryOverride?: string;
  rejectionReason?: "filter_override";
}

interface CandidatesReport {
  generatedAt: string;
  batch: string;
  stats: {
    totalCandidates: number;
    existingPackages: number;
    projectedNewComparisons: number;
  };
  candidates: CandidateEntry[];
}

interface SeedCategory {
  slug: string;
  name: string;
  packages: string[];
}

interface SeedData {
  categories: SeedCategory[];
}

const CATEGORY_NAME_MAP: Record<string, string> = {
  "state-management": "State Management",
  "css-framework": "CSS Framework",
  testing: "Testing",
  "http-client": "HTTP Client",
  "orm-database": "ORM & Database",
  validation: "Validation",
  "ui-components": "UI Components",
  "meta-framework": "Meta Framework",
  bundler: "Bundler",
  "date-time": "Date & Time",
  animation: "Animation",
  form: "Form",
  routing: "Routing",
  auth: "Authentication",
  "package-manager": "Package Manager",
  linting: "Linting & Formatting",
  monorepo: "Monorepo",
  api: "API",
  "file-upload": "File Upload",
  email: "Email",
  pdf: "PDF",
  icons: "Icons",
  markdown: "Markdown",
  websocket: "WebSocket",
  image: "Image Processing",
  logging: "Logging",
  cli: "CLI",
  i18n: "Internationalization",
  charts: "Charts",
  table: "Table",
  "rich-text-editor": "Rich Text Editor",
  "drag-drop": "Drag & Drop",
  "toast-notification": "Toast & Notification",
  "modal-dialog": "Modal & Dialog",
  search: "Search",
  caching: "Caching",
  queue: "Queue",
  "data-fetching": "Data Fetching",
  "frontend-framework": "Frontend Framework",
  "backend-framework": "Backend Framework",
  runtime: "JavaScript Runtime",
  baas: "Backend as a Service",
  payment: "Payment",
  "serverless-db": "Serverless Database",
  "auth-management": "Auth Management",
};

function loadCandidates(): CandidatesReport | null {
  const path = resolve("data/candidates.json");
  if (!existsSync(path)) {
    console.error("[ERROR] data/candidates.json not found");
    console.error("Run 'pnpm discover' first to generate candidates");
    return null;
  }
  try {
    return JSON.parse(readFileSync(path, "utf-8"));
  } catch (err) {
    console.error(`[ERROR] Failed to parse data/candidates.json: ${(err as Error).message}`);
    return null;
  }
}

function loadSeedPackages(): SeedData | null {
  const path = resolve("data/seed-packages.json");
  if (!existsSync(path)) {
    console.error("[ERROR] data/seed-packages.json not found");
    return null;
  }
  try {
    return JSON.parse(readFileSync(path, "utf-8"));
  } catch (err) {
    console.error(`[ERROR] Failed to parse data/seed-packages.json: ${(err as Error).message}`);
    return null;
  }
}

function loadBlocklist(): { packages: string[] } {
  const path = resolve("data/blocklist.json");
  if (!existsSync(path)) {
    console.warn("[WARN] data/blocklist.json not found, creating empty blocklist");
    return { packages: [] };
  }
  try {
    return JSON.parse(readFileSync(path, "utf-8"));
  } catch (err) {
    console.error(`[ERROR] Failed to parse data/blocklist.json: ${(err as Error).message}`);
    return { packages: [] };
  }
}

async function main() {
  const options = parseApprovalOptions(process.argv.slice(2));
  const { dryRun, autoCollect, preparePr } = options;

  console.log("=== Package Approval ===");
  console.log(`Mode: ${dryRun ? "DRY RUN" : "LIVE"}`);
  if (autoCollect) console.log("Auto-collect: enabled");
  if (preparePr) console.info("Production: deferred until PR merge");
  console.log();

  const report = loadCandidates();
  if (!report) {
    process.exit(1);
  }

  console.log(`Batch: ${report.batch} (generated ${report.generatedAt})`);

  if (!report.candidates || report.candidates.length === 0) {
    console.log("No candidates to process. Run 'pnpm discover' first.");
    return;
  }

  console.log(`Total candidates: ${report.candidates.length}\n`);

  const approved: CandidateEntry[] = [];
  const rejected: CandidateEntry[] = [];
  const blocklisted: CandidateEntry[] = [];
  const pending: CandidateEntry[] = [];
  const invalid: CandidateEntry[] = [];

  const validDecisions = new Set(["approve", "reject", "blocklist", "pending"]);

  for (const c of report.candidates) {
    if (!validDecisions.has(c.decision)) {
      invalid.push(c);
      console.warn(`  [WARN] "${c.name}" has invalid decision "${c.decision}" — skipping`);
      continue;
    }
    switch (c.decision) {
      case "approve":
        approved.push(c);
        break;
      case "reject":
        rejected.push(c);
        break;
      case "blocklist":
        blocklisted.push(c);
        break;
      default:
        pending.push(c);
    }
  }

  console.log("Decisions:");
  console.log(`  approve:   ${approved.length}`);
  console.log(`  reject:    ${rejected.length}`);
  console.log(`  blocklist: ${blocklisted.length}`);
  console.log(`  pending:   ${pending.length} (skipped)`);
  if (invalid.length > 0) console.log(`  invalid:   ${invalid.length} (skipped)`);

  if (pending.length > 0) {
    console.log(`\n[INFO] ${pending.length} pending candidates will not be processed`);
    for (const c of pending) {
      console.log(`  - ${c.name} (${c.suggestedCategory})`);
    }
  }

  if (approved.length === 0 && rejected.length === 0 && blocklisted.length === 0) {
    console.log("\nNothing to process. Set decisions in data/candidates.json first.");
    return;
  }

  let filtered: CandidateEntry[] = [];
  let actualApproved = approved;
  let pendingSeedWrite: { path: string; content: string } | null = null;

  if (approved.length > 0) {
    console.log("\n--- Approved packages ---");
    const seedData = loadSeedPackages();
    if (!seedData) {
      process.exit(1);
    }

    const existingNames = new Set(seedData.categories.flatMap((cat) => cat.packages));

    for (const c of approved) {
      const reason = filterCandidate(c.name, c.description, existingNames);
      if (reason) {
        console.log(`  ⚠ ${c.name} → BLOCKED by smart filter (${formatFilterReason(reason)})`);
        filtered.push(c);
      }
    }

    actualApproved = approved.filter((c) => !filtered.includes(c));

    for (const c of actualApproved) {
      const categorySlug = c.categoryOverride ?? c.suggestedCategory;
      let category = seedData.categories.find((cat) => cat.slug === categorySlug);

      if (!category) {
        const categoryName =
          CATEGORY_NAME_MAP[categorySlug] ??
          categorySlug
            .split("-")
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(" ");

        category = { slug: categorySlug, name: categoryName, packages: [] };
        seedData.categories.push(category);
        console.log(`  [NEW CATEGORY] ${categorySlug} ("${categoryName}")`);
      }

      if (!category.packages.includes(c.name)) {
        if (category.packages.length >= MAX_PACKAGES_PER_CATEGORY) {
          throw new Error(
            `Category ${categorySlug} reached the ${MAX_PACKAGES_PER_CATEGORY}-package limit`
          );
        }
        category.packages.push(c.name);
        category.packages.sort();
        console.log(`  ✓ ${c.name} → ${categorySlug} (${category.packages.length} packages)`);
      } else {
        console.log(`  ⊘ ${c.name} already in ${categorySlug}`);
      }
    }

    if (!dryRun) {
      const seedPath = resolve("data/seed-packages.json");
      pendingSeedWrite = {
        path: seedPath,
        content: JSON.stringify(seedData, null, 2) + "\n",
      };
    }
  }

  if (rejected.length > 0) {
    console.log("\n--- Rejected packages ---");
    for (const c of rejected) {
      console.log(`  ✗ ${c.name} (${c.suggestedCategory})`);
    }
  }

  if (blocklisted.length > 0) {
    console.log("\n--- Blocklisted packages ---");
    for (const c of blocklisted) {
      console.log(`  ⊘ ${c.name} (permanently excluded)`);
    }
  }

  if (!dryRun) {
    if (!preparePr) {
      console.info("\n--- Updating database ---");
      const statusUpdates = buildCandidateStatusUpdates(
        {
          approved: actualApproved.map((candidate) => candidate.name),
          filtered: filtered.map((candidate) => candidate.name),
          rejected: rejected.map((candidate) => candidate.name),
          blocklisted: blocklisted.map((candidate) => candidate.name),
        },
        new Date()
      );
      const updatedCount = await persistCandidateStatusUpdates(
        statusUpdates,
        report.batch,
        "candidate DB updates did not match every decision"
      );
      console.info(`DB: ${updatedCount} statuses updated`);
    }

    if (pendingSeedWrite) {
      writeFileSync(pendingSeedWrite.path, pendingSeedWrite.content);
      console.info("Updated: data/seed-packages.json");
    }

    const blocklist = loadBlocklist();
    for (const c of blocklisted) {
      if (!blocklist.packages.includes(c.name)) {
        blocklist.packages.push(c.name);
      }
    }
    blocklist.packages.sort();
    const blocklistPath = resolve("data/blocklist.json");
    writeFileSync(blocklistPath, JSON.stringify(blocklist, null, 2) + "\n");
    if (blocklisted.length > 0) {
      console.log(`Blocklist: ${blocklist.packages.length} total entries`);
    }

    runApprovalProduction(
      options,
      actualApproved.map((candidate) => candidate.name),
      {
        seed: () => {
          console.info("\n--- Running seed ---");
          try {
            execSync("pnpm seed", { stdio: "inherit" });
          } catch (err) {
            console.error(`[ERROR] Seed failed: ${(err as Error).message}`);
            throw err;
          }
        },
        collect: (names) => {
          console.info("\n--- Auto-collecting data ---");
          const nameFilter = names.join(",");
          try {
            execFileSync("pnpm", ["collect:npm", "--", `--names=${nameFilter}`], {
              stdio: "inherit",
            });
            execFileSync("pnpm", ["collect:github", "--", `--names=${nameFilter}`], {
              stdio: "inherit",
            });
          } catch (err) {
            console.error(`[ERROR] Auto-collect failed: ${(err as Error).message}`);
            console.error(
              `You can run 'pnpm collect:npm -- --names=${nameFilter} && pnpm collect:github -- --names=${nameFilter}' manually`
            );
            throw err;
          }
        },
      }
    );

    const reportPath = resolve("data/candidates.json");
    if (preparePr) {
      const filteredNames = new Set(filtered.map((candidate) => candidate.name));
      const preparedReport: CandidatesReport = {
        ...report,
        candidates: report.candidates.map((candidate) =>
          filteredNames.has(candidate.name)
            ? { ...candidate, decision: "reject", rejectionReason: "filter_override" }
            : candidate
        ),
      };
      writeFileSync(reportPath, JSON.stringify(preparedReport, null, 2) + "\n");
      console.info("Prepared: data/candidates.json");
    } else {
      const emptyReport: CandidatesReport = {
        generatedAt: new Date().toISOString(),
        batch: report.batch,
        stats: {
          totalCandidates: 0,
          existingPackages: 0,
          projectedNewComparisons: 0,
        },
        candidates: [],
      };
      writeFileSync(reportPath, JSON.stringify(emptyReport, null, 2) + "\n");
      console.info("Cleared: data/candidates.json");
    }
    writeStepOutput("data_ready", "true");
  }

  const filterCount = filtered.length;
  console.log(
    `\n=== Summary ===\n${actualApproved.length} approved, ${rejected.length} rejected, ${blocklisted.length} blocklisted${filterCount > 0 ? `, ${filterCount} filter-blocked` : ""}`
  );

  const approvedRows = actualApproved
    .map(
      (c) =>
        `| \`${c.name}\` | ${c.categoryOverride ?? c.suggestedCategory} | ${c.weeklyDownloads.toLocaleString()}/wk |`
    )
    .join("\n");

  const summaryParts: string[] = [
    `## Approval Outcome — ${report.batch}`,
    "",
    "| Outcome | Count |",
    "|---------|-------|",
    `| ✅ Final approved | ${actualApproved.length} |`,
  ];
  if (filterCount > 0) summaryParts.push(`| ⚠ Filter-blocked | ${filterCount} |`);
  summaryParts.push(`| ❌ Rejected | ${rejected.length} |`);
  if (blocklisted.length > 0) summaryParts.push(`| ⊘ Blocklisted | ${blocklisted.length} |`);
  if (autoCollect && actualApproved.length > 0) {
    summaryParts.push("", `🔄 Auto-collect: enabled (${actualApproved.length} packages)`);
  }
  if (preparePr && actualApproved.length > 0) {
    summaryParts.push("", "⏸ Production seed and collection are deferred until PR merge.");
  }
  if (actualApproved.length > 0) {
    summaryParts.push(
      "",
      "**Approved packages:**",
      "",
      "| Package | Category | Weekly downloads |",
      "|---------|----------|------------------|",
      approvedRows
    );
  } else {
    summaryParts.push(
      "",
      "> **No packages approved.** Quality bar maintained — candidates either failed smart filter, fell below 70 score threshold, or did not fit any open category."
    );
    if (!dryRun) {
      emitWarningAnnotation(
        `No packages approved this batch (${report.batch}). Quality bar held — see job summary for details.`
      );
    }
  }
  writeStepSummary(summaryParts.join("\n") + "\n");

  if (dryRun) {
    console.log("\nDRY RUN — no changes applied");
    console.log("Remove --dry-run to apply these changes");
  } else if (preparePr && actualApproved.length > 0) {
    console.info("\nNext step: review and merge the automation PR to start production promotion");
  } else if (actualApproved.length > 0) {
    console.log("\nNext steps:");
    console.log("  1. git add data/");
    console.log('  2. git commit -m "approve: add new packages"');
    console.log("  3. git push");
    console.log("  4. Nightly build will generate AI content + deploy");
  }
}

main().catch((err) => {
  console.error(`\n[FATAL] Approval failed: ${err.message}`);
  if (err.stack) console.error(err.stack);
  process.exit(1);
});
