import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/pg-proxy";
import { saveGithubStats } from "../lib/collect/github-stats";

async function save(storedStars: number | null, newStars: number) {
  const writes: { sql: string; params: unknown[] }[] = [];
  const db = drizzle(async (sql, params) => {
    writes.push({ sql, params });
    return { rows: [] };
  }) as unknown as Parameters<typeof saveGithubStats>[0];

  let output = "";
  const { write } = process.stdout;
  process.stdout.write = ((chunk: string) => {
    output += chunk;
    return true;
  }) as typeof process.stdout.write;
  try {
    const saved = await saveGithubStats(
      db,
      {
        id: 7,
        name: "prisma",
        githubOwner: "prisma",
        githubRepo: "prisma-cli",
        stars: storedStars,
      },
      {
        stars: newStars,
        forks: 6,
        openIssues: 54,
        subscribers: 3,
        lastPush: new Date("2026-12-26T00:00:00Z"),
        language: "TypeScript",
        topics: ["orm"],
        archived: false,
      }
    );
    return { saved, writes, output };
  } finally {
    process.stdout.write = write;
  }
}

const dropped = await save(47_759, 27);
assert.equal(dropped.saved, false);
assert.deepEqual(dropped.writes, []);
assert.equal(
  dropped.output,
  "::warning::GitHub stars dropped, kept the stored values: prisma prisma/prisma-cli from 47759 to 27\n"
);

assert.equal((await save(1001, 500)).saved, false);

for (const [storedStars, newStars] of [
  [1001, 501],
  [2000, 1000],
  [1000, 1],
  [27, 47_759],
  [null, 27],
] as const) {
  const { saved, writes, output } = await save(storedStars, newStars);
  const label = `${storedStars} to ${newStars}`;
  assert.equal(saved, true, label);
  assert.equal(output, "", label);
  assert.equal(writes.length, 1, label);
  assert.match(writes[0].sql, /insert into "github_stats".*on conflict \("package_id"\) do update/);
  assert.deepEqual(writes[0].params.slice(0, 5), [7, newStars, 6, 54, 3], label);
}
