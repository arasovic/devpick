import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { setImmediate } from "node:timers/promises";
import { getTableColumns } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/pg-proxy";
import { weeklyDownloadsWindow } from "../../src/lib/downloads";
import { formatNumber } from "../../src/lib/format";
import { candidates } from "../../src/lib/schema";
import { run, type EvaluationDeps } from "../evaluate-candidates";
import type { EvaluationDecision } from "../lib/discovery/evaluation-selection";

delete process.env.GITHUB_STEP_SUMMARY;
delete process.env.MAX_AUTO_APPROVE;
process.env.OPENROUTER_API_KEY = "test-key";

const decide = (
  name: string,
  decision: EvaluationDecision["decision"],
  score: number
): EvaluationDecision => ({ name, decision, score, reasoning: `${name} reasoning` });

const candidateRow = (name: string) => {
  const values: Record<string, unknown> = {
    name,
    discoverySource: "npm-search",
    suggestedCategory: "queue",
    status: "pending",
  };
  return Object.keys(getTableColumns(candidates)).map((column) => values[column] ?? null);
};

async function evaluate(scenario: {
  pending: string[];
  replies: EvaluationDecision[][];
  args?: string[];
  unmatchedUpdates?: number;
}) {
  const { pending, replies, args = [], unmatchedUpdates = 0 } = scenario;
  const events: string[] = [];
  const queries: string[] = [];
  const prompts: string[] = [];
  const reports: { path: string; contents: string }[] = [];
  let updateSql = "";
  let payload: { name: string; score: number; reasoning: string; revision: string }[] = [];
  let output = "";
  const rowsByTable: Record<string, unknown[][]> = {
    candidates: pending.map(candidateRow),
    categories: [[7, "queue", "Queue"]],
    daily_downloads: [["bullmq", "2500000"]],
    package_categories: [["bullmq", 15_000]],
  };

  const db = drizzle(async (sql, params, method) => {
    if (method === "execute") {
      events.push("update");
      updateSql = sql.replace(/\s+/g, " ").trim();
      payload = JSON.parse(params[0]);
      const rows = payload.slice(unmatchedUpdates).map(({ name }) => ({ name }));
      return { rows: { rows } as never };
    }
    events.push("query");
    queries.push(sql);
    return { rows: rowsByTable[/from "(\w+)"/.exec(sql)?.[1] ?? ""] };
  }) as unknown as EvaluationDeps["db"];

  const { exit } = process;
  const writes = [process.stdout.write, process.stderr.write] as const;
  const capture = ((chunk: string) => {
    output += chunk;
    return true;
  }) as typeof process.stdout.write;
  process.exit = ((code) => {
    throw new Error(`exit ${code}`);
  }) as typeof process.exit;
  process.stdout.write = capture;
  process.stderr.write = capture;
  let error = "";
  try {
    await run({
      args,
      db,
      warmupDb: async () => {
        await setImmediate();
        events.push("warmup");
      },
      callModel: async (_system, user, _maxTokens, schema) => {
        events.push("model");
        const decisions = replies[prompts.push(user) - 1];
        if (!decisions) throw new Error("model unavailable");
        return {
          data: schema.parse({ decisions, summary: "batch" }),
          model: "fake",
          usage: { promptTokens: 1, completionTokens: 1 },
          finishReason: "stop",
        };
      },
      writeReport: (path, contents) => {
        events.push("report");
        reports.push({ path, contents });
      },
    });
  } catch (caught) {
    error = (caught as Error).message;
  } finally {
    process.exit = exit;
    [process.stdout.write, process.stderr.write] = writes;
  }

  return {
    effects: events.filter((event) => event !== "query"),
    error,
    events,
    output,
    payload,
    prompts,
    queries,
    reports,
    updateSql,
  };
}

const reportedDecisions = (contents: string) =>
  Object.fromEntries(
    JSON.parse(contents).candidates.map((entry: { name: string; decision: string }) => [
      entry.name,
      entry.decision,
    ])
  );

const empty = await evaluate({ pending: [], replies: [] });
assert.equal(empty.error, "");
assert.deepEqual(empty.effects, ["warmup"]);

const modelFailure = await evaluate({ pending: ["a"], replies: [] });
assert.equal(modelFailure.error, "exit 1");
assert.match(modelFailure.output, /\[FATAL\] AI evaluation failed: model unavailable\n/);
assert.match(modelFailure.output, /Fail-closed: 0 packages approved\.\n/);
assert.deepEqual(modelFailure.effects, ["warmup", "model"]);

const nameFromOtherChunk = await evaluate({
  pending: Array.from({ length: 21 }, (_, index) => `candidate-${index}`),
  replies: [[], [decide("candidate-0", "approve", 90)]],
});
assert.equal(nameFromOtherChunk.error, "exit 1");
assert.match(nameFromOtherChunk.output, /Unknown candidate name/);
assert.deepEqual(nameFromOtherChunk.effects, ["warmup", "model", "model"]);

const skipped = await evaluate({
  pending: ["kept", "skipped"],
  replies: [[decide("kept", "approve", 90)]],
});
assert.equal(skipped.error, "");
assert.match(
  skipped.output,
  /^::warning::Evaluation returned no decision for 1 candidates; they become score-0 rejects: skipped$/m
);
assert.equal(skipped.payload.find(({ name }) => name === "skipped")?.score, 0);
assert.deepEqual(reportedDecisions(skipped.reports[0].contents), {
  kept: "approve",
  skipped: "reject",
});

const dryRun = await evaluate({
  pending: ["a"],
  replies: [[decide("a", "approve", 90)]],
  args: ["--dry-run"],
});
assert.equal(dryRun.error, "");
assert.deepEqual(dryRun.effects, ["warmup", "model"]);

const partialUpdate = await evaluate({
  pending: ["a", "b"],
  replies: [[decide("a", "approve", 90), decide("b", "reject", 10)]],
  unmatchedUpdates: 1,
});
assert.match(partialUpdate.error, /did not match every pending candidate/);
assert.deepEqual(partialUpdate.effects, ["warmup", "model", "update"]);

const complete = await evaluate({
  pending: ["below", "fourth", "third", "second", "first", "spam"],
  replies: [
    [
      decide("below", "approve", 69),
      decide("fourth", "approve", 70),
      decide("third", "approve", 80),
      decide("second", "approve", 90),
      decide("first", "approve", 95),
      decide("spam", "blocklist", 5),
    ],
  ],
});
assert.equal(complete.error, "");
assert.deepEqual(complete.effects, ["warmup", "model", "update", "report"]);
assert.deepEqual(complete.events.slice(0, 2), ["warmup", "query"]);
assert.equal(complete.reports[0].path, resolve("data/candidates.json"));
assert.deepEqual(reportedDecisions(complete.reports[0].contents), {
  first: "approve",
  second: "approve",
  third: "approve",
  fourth: "pending",
  below: "reject",
  spam: "blocklist",
});
const revision = JSON.parse(complete.reports[0].contents).batch;
assert.match(revision, /^eval:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
assert.deepEqual(
  complete.payload,
  [
    ["first", 95],
    ["second", 90],
    ["third", 80],
    ["below", 69],
    ["spam", 5],
    ["fourth", 70],
  ].map(([name, score]) => ({ name, score, reasoning: `${name} reasoning`, revision }))
);

for (const clause of [
  "FROM jsonb_to_recordset($1::jsonb) AS item(name text, score integer, reasoning text, revision text)",
  "SELECT count(*)::integer AS count FROM candidates JOIN payload ON payload.name = candidates.name WHERE candidates.status = 'pending' )",
  "SET ai_score = payload.score, ai_reasoning = payload.reasoning, batch_id = payload.revision FROM payload",
  "WHERE candidates.name = payload.name AND candidates.status = 'pending' AND (SELECT count FROM matched) = (SELECT count(*) FROM payload) RETURNING candidates.name",
]) {
  assert.ok(complete.updateSql.includes(clause), `Missing update clause: ${clause}`);
}

const weeklyQuery = complete.queries.find((sql) => sql.includes('sum("daily_downloads"'));
assert.ok(weeklyQuery?.includes(new PgDialect().sqlToQuery(weeklyDownloadsWindow).sql));
assert.match(complete.prompts[0], /bullmq \| 2\.5M\/wk \| 15\.0K stars/);
for (const total of [0, 999, 1_000, 999_950, 999_950_000]) {
  assert.equal(formatNumber(String(total) as unknown as number), formatNumber(total));
}

process.env.DATABASE_URL = "postgresql://test:test@db.invalid/test";
const entrypoint = spawnSync(
  "node_modules/.bin/tsx",
  ["scripts/evaluate-candidates.ts", "--unknown"],
  { encoding: "utf8" }
);
assert.equal(entrypoint.status, 1);
assert.match(
  entrypoint.stderr,
  /\[FATAL\] Evaluation failed: Unknown evaluation option: --unknown/
);
