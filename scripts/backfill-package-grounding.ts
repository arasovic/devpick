import "dotenv/config";
import { sql } from "drizzle-orm";
import { db, warmupDb } from "./lib/db";
import { packageGrounding, packages } from "../src/lib/schema";
import { createRequestThrottle, encodePackageName, fetchWithRetry } from "./lib/api";
import { parseGitHubReadme, parseNpmRegistryDocument } from "./lib/external-schemas";
import {
  prepareGroundingSnapshot,
  readBoundedResponse,
  isGroundingReadmeCandidateSufficient,
  isUsableCurrentGroundingSnapshot,
  type ExistingGroundingSnapshot,
  type GroundingReadmeCandidate,
  type PreparedGroundingSnapshot,
} from "./lib/grounding-collection";
import { writeStepSummary } from "./lib/step-summary";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run") || !args.includes("--yes");
const namesArg = args.find((arg) => arg.startsWith("--names="));
const names = namesArg
  ? new Set(
      namesArg
        .slice("--names=".length)
        .split(",")
        .map((name) => name.trim())
        .filter(Boolean)
    )
  : null;
const beforeRequest = createRequestThrottle(100);

interface Counts {
  npm: number;
  github: number;
  unchanged: number;
  missing: number;
  errors: number;
}

function toExistingGrounding(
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

async function fetchNpmReadme(packageName: string): Promise<GroundingReadmeCandidate | null> {
  const url = `https://registry.npmjs.org/${encodePackageName(packageName)}`;
  const response = await fetchWithRetry(url, {}, 3, 30_000, beforeRequest);
  if (!response.ok) return null;
  const document = parseNpmRegistryDocument(JSON.parse(await readBoundedResponse(response)));
  return document.readme ? { text: document.readme, url } : null;
}

function buildGitHubReadmeUrl(owner: string, repo: string, directory: string | null): string {
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/readme`;
  if (!directory) return base;
  const segments = directory.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) {
    throw new Error("invalid_repository_directory");
  }
  return `${base}/${segments.map(encodeURIComponent).join("/")}`;
}

async function fetchGitHubReadme(
  owner: string | null,
  repo: string | null,
  directory: string | null
): Promise<GroundingReadmeCandidate | null> {
  if (!owner || !repo) return null;
  const headers: HeadersInit = { Accept: "application/vnd.github+json" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const response = await fetchWithRetry(
    buildGitHubReadmeUrl(owner, repo, directory),
    { headers },
    3,
    30_000,
    beforeRequest
  );
  if (!response.ok) return null;
  const readme = parseGitHubReadme(JSON.parse(await readBoundedResponse(response)));
  return { text: readme.text, url: readme.url };
}

async function persistSnapshot(snapshot: PreparedGroundingSnapshot): Promise<void> {
  await db
    .insert(packageGrounding)
    .values(snapshot)
    .onConflictDoUpdate({
      target: packageGrounding.packageId,
      set: {
        packageVersion: sql`excluded.package_version`,
        sourceKind: sql`excluded.source_kind`,
        sourceUrl: sql`excluded.source_url`,
        sourceText: sql`excluded.source_text`,
        sourceHash: sql`excluded.source_hash`,
        fetchedAt: sql`now()`,
      },
    });
}

function printSummary(counts: Counts, total: number): void {
  const mode = dryRun ? "dry-run" : "write";
  const summary = `Grounding backfill (${mode}): total=${total} npm=${counts.npm} github=${counts.github} unchanged=${counts.unchanged} missing=${counts.missing} errors=${counts.errors}`;
  console.info(summary);
  if (process.env.GITHUB_STEP_SUMMARY) {
    writeStepSummary(
      `## Package grounding backfill\n\n- Mode: ${mode}\n- Total: ${total}\n- npm: ${counts.npm}\n- GitHub: ${counts.github}\n- Unchanged: ${counts.unchanged}\n- Missing: ${counts.missing}\n- Errors: ${counts.errors}`
    );
  }
}

async function main(): Promise<void> {
  await warmupDb();
  const allPackages = await db
    .select({
      id: packages.id,
      name: packages.name,
      latestVersion: packages.latestVersion,
      githubOwner: packages.githubOwner,
      githubRepo: packages.githubRepo,
    })
    .from(packages);
  let groundingRows: Array<typeof packageGrounding.$inferSelect> = [];
  const repositoryDirectories = new Map<number, string | null>();
  try {
    groundingRows = await db.select().from(packageGrounding);
    const directoryRows = await db
      .select({ id: packages.id, repositoryDirectory: packages.repositoryDirectory })
      .from(packages);
    for (const row of directoryRows) {
      repositoryDirectories.set(row.id, row.repositoryDirectory);
    }
  } catch {
    if (!dryRun) {
      throw new Error("Grounding schema is unavailable; apply the approved migration first");
    }
    console.warn(
      "Grounding schema is unavailable; dry-run will assess sources without stored snapshots"
    );
  }
  const selectedPackages = names ? allPackages.filter((pkg) => names.has(pkg.name)) : allPackages;
  if (names && selectedPackages.length !== names.size) {
    const found = new Set(selectedPackages.map((pkg) => pkg.name));
    const unknown = [...names].filter((name) => !found.has(name));
    throw new Error(`Unknown package names: ${unknown.join(", ")}`);
  }

  console.info(
    `${dryRun ? "Dry-run" : "Write mode"}: assessing ${selectedPackages.length} packages sequentially`
  );
  const groundingByPackageId = new Map(groundingRows.map((row) => [row.packageId, row]));
  const counts: Counts = { npm: 0, github: 0, unchanged: 0, missing: 0, errors: 0 };

  for (const pkg of selectedPackages) {
    const existingRow = groundingByPackageId.get(pkg.id);
    const existing = toExistingGrounding(existingRow);
    const currentExisting = existing?.packageVersion === pkg.latestVersion ? existing : null;
    if (!pkg.latestVersion) {
      counts.missing++;
      console.warn(`${pkg.name}: missing package version`);
      continue;
    }
    let npmReadme: GroundingReadmeCandidate | null = null;
    let githubReadme: GroundingReadmeCandidate | null = null;
    try {
      npmReadme = await fetchNpmReadme(pkg.name);
    } catch {
      counts.errors++;
    }
    const npmReadmeUsable = isGroundingReadmeCandidateSufficient({
      packageName: pkg.name,
      version: pkg.latestVersion,
      sourceKind: "npm_readme",
      candidate: npmReadme,
    });
    const currentNpmUsable =
      currentExisting?.sourceKind === "npm_readme" &&
      isUsableCurrentGroundingSnapshot(currentExisting, pkg.latestVersion, pkg.name);
    if (!npmReadmeUsable && !currentNpmUsable) {
      try {
        githubReadme = await fetchGitHubReadme(
          pkg.githubOwner,
          pkg.githubRepo,
          repositoryDirectories.get(pkg.id) ?? null
        );
      } catch {
        counts.errors++;
      }
    }

    const snapshot = prepareGroundingSnapshot({
      packageId: pkg.id,
      packageName: pkg.name,
      version: pkg.latestVersion,
      npmReadme,
      githubReadme,
      existing,
    });
    if (snapshot) {
      if (!dryRun) await persistSnapshot(snapshot);
      counts[snapshot.sourceKind === "npm_readme" ? "npm" : "github"]++;
      console.info(
        `${pkg.name}: ${dryRun ? "proposed" : "saved"} ${snapshot.sourceKind} ${snapshot.sourceHash}`
      );
      continue;
    }
    if (
      currentExisting &&
      isUsableCurrentGroundingSnapshot(currentExisting, pkg.latestVersion, pkg.name)
    ) {
      counts[currentExisting.sourceKind === "npm_readme" ? "npm" : "github"]++;
      counts.unchanged++;
      console.info(
        `${pkg.name}: unchanged ${currentExisting.sourceKind} ${currentExisting.sourceHash}`
      );
      continue;
    }

    counts.missing++;
    console.warn(`${pkg.name}: no authoritative source available`);
  }

  printSummary(counts, selectedPackages.length);
  if (!dryRun && counts.missing > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`Grounding backfill failed: ${(error as Error).message}`);
  process.exitCode = 1;
});
