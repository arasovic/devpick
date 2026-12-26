import { sql } from "drizzle-orm";
import { githubStats } from "../../../src/lib/schema";
import type { parseGitHubRepository } from "../external-schemas";
import { emitWarningAnnotation } from "../step-summary";

const GUARDED_STARS = 1000;

interface StoredRepository {
  id: number;
  name: string;
  githubOwner: string | null;
  githubRepo: string | null;
  stars: number | null;
}

export async function saveGithubStats(
  db: (typeof import("../db"))["db"],
  pkg: StoredRepository,
  data: ReturnType<typeof parseGitHubRepository>
): Promise<boolean> {
  if (pkg.stars !== null && pkg.stars > GUARDED_STARS && data.stars < pkg.stars / 2) {
    emitWarningAnnotation(
      `GitHub stars dropped, kept the stored values: ${pkg.name} ${pkg.githubOwner}/${pkg.githubRepo} from ${pkg.stars} to ${data.stars}`
    );
    return false;
  }

  await db
    .insert(githubStats)
    .values({ packageId: pkg.id, ...data })
    .onConflictDoUpdate({
      target: githubStats.packageId,
      set: {
        stars: sql`excluded.stars`,
        forks: sql`excluded.forks`,
        openIssues: sql`excluded.open_issues`,
        subscribers: sql`excluded.subscribers`,
        lastPush: sql`excluded.last_push`,
        language: sql`excluded.language`,
        topics: sql`excluded.topics`,
        archived: sql`excluded.archived`,
        fetchedAt: sql`now()`,
      },
    });
  return true;
}
