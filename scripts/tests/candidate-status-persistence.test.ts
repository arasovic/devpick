import assert from "node:assert/strict";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

process.env.DATABASE_URL = "";
const { persistCandidateStatusUpdates } =
  await import("../lib/discovery/candidate-status-persistence");

const reviewed_at = "2026-12-23T00:00:00.000Z";
const updates = [
  { name: "zod", status: "approved", reviewed_at, reject_reason: null },
  { name: "left-pad", status: "rejected", reviewed_at, reject_reason: "manual_reject" },
];

function createFakeDatabase(returnedRows: number) {
  const calls: string[] = [];
  const queries: SQL[] = [];
  return {
    calls,
    queries,
    warmupDb: async () => {
      await Promise.resolve();
      calls.push("warmup");
    },
    db: {
      execute: async (query: SQL) => {
        calls.push("query");
        queries.push(query);
        return { rows: Array.from({ length: returnedRows }, () => ({})) };
      },
    },
  };
}

const idle = createFakeDatabase(0);
assert.equal(await persistCandidateStatusUpdates(idle, [], "2026-W52", "mismatch"), 0);
assert.deepEqual(idle.calls, []);

const matching = createFakeDatabase(2);
assert.equal(await persistCandidateStatusUpdates(matching, updates, "2026-W52", "mismatch"), 2);
assert.deepEqual(matching.calls, ["warmup", "query"]);

for (const returnedRows of [0, 1, 3]) {
  await assert.rejects(
    persistCandidateStatusUpdates(
      createFakeDatabase(returnedRows),
      updates,
      "2026-W52",
      "updates did not match"
    ),
    { message: "updates did not match" }
  );
}

const closing = createFakeDatabase(2);
await persistCandidateStatusUpdates(closing, updates, "2026-W52", "mismatch", true);

const [statement, closingStatement] = [matching, closing].map(({ queries }) => {
  const { sql, params } = new PgDialect().sqlToQuery(queries[0]);
  assert.equal(params.length, 1);
  return { sql: sql.replace(/\s+/g, " ").trim(), payload: JSON.parse(params[0] as string) };
});

assert.deepEqual(
  statement.payload,
  updates.map((update) => ({
    ...update,
    revision: "2026-W52",
    allow_closed_discard_transition: false,
  }))
);
assert.deepEqual(
  closingStatement.payload,
  updates.map((update) => ({
    ...update,
    revision: "2026-W52",
    allow_closed_discard_transition: true,
  }))
);

const transitionGuard =
  "candidates.batch_id = payload.revision AND ( candidates.status = 'pending' OR ( candidates.status = payload.status AND candidates.reject_reason IS NOT DISTINCT FROM payload.reject_reason ) OR ( payload.allow_closed_discard_transition AND candidates.status = 'rejected' AND candidates.reject_reason = 'pr_closed_unmerged' ) )";
for (const clause of [
  "WITH payload AS ( SELECT * FROM jsonb_to_recordset($1::jsonb) AS item(",
  `matched AS ( SELECT count(*)::integer AS count FROM candidates JOIN payload ON payload.name = candidates.name AND ${transitionGuard} )`,
  `UPDATE candidates SET status = payload.status, reviewed_at = payload.reviewed_at, reject_reason = payload.reject_reason FROM payload WHERE candidates.name = payload.name AND ${transitionGuard} AND (SELECT count FROM matched) = (SELECT count(*) FROM payload) RETURNING candidates.name`,
]) {
  assert.ok(statement.sql.includes(clause), `status update SQL lost: ${clause}`);
}
