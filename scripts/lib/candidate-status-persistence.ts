import { sql, type SQL } from "drizzle-orm";
import {
  buildCandidateStatusPersistencePayload,
  type CandidateStatusUpdate,
} from "./candidate-status-updates";

interface StatusDatabase {
  db: { execute(query: SQL): PromiseLike<{ rows: unknown[] }> };
  warmupDb: () => Promise<void>;
}

export async function persistCandidateStatusUpdates(
  { db, warmupDb }: StatusDatabase,
  updates: CandidateStatusUpdate[],
  revision: string,
  failureMessage: string,
  allowClosedDiscardTransition = false
): Promise<number> {
  if (updates.length === 0) return 0;
  await warmupDb();
  const statusPayload = JSON.stringify(
    buildCandidateStatusPersistencePayload(updates, revision, allowClosedDiscardTransition)
  );
  const updateResult = await db.execute(sql`
    WITH payload AS (
      SELECT *
      FROM jsonb_to_recordset(${statusPayload}::jsonb)
        AS item(
          name text,
          status text,
          reviewed_at timestamptz,
          reject_reason text,
          revision text,
          allow_closed_discard_transition boolean
        )
    ), matched AS (
      SELECT count(*)::integer AS count
      FROM candidates
      JOIN payload ON payload.name = candidates.name
        AND candidates.batch_id = payload.revision
        AND (
          candidates.status = 'pending'
          OR (
            candidates.status = payload.status
            AND candidates.reject_reason IS NOT DISTINCT FROM payload.reject_reason
          )
          OR (
            payload.allow_closed_discard_transition
            AND candidates.status = 'rejected'
            AND candidates.reject_reason = 'pr_closed_unmerged'
          )
        )
    )
    UPDATE candidates
    SET
      status = payload.status,
      reviewed_at = payload.reviewed_at,
      reject_reason = payload.reject_reason
    FROM payload
    WHERE candidates.name = payload.name
      AND candidates.batch_id = payload.revision
      AND (
        candidates.status = 'pending'
        OR (
          candidates.status = payload.status
          AND candidates.reject_reason IS NOT DISTINCT FROM payload.reject_reason
        )
        OR (
          payload.allow_closed_discard_transition
          AND candidates.status = 'rejected'
          AND candidates.reject_reason = 'pr_closed_unmerged'
        )
      )
      AND (SELECT count FROM matched) = (SELECT count(*) FROM payload)
    RETURNING candidates.name
  `);
  if (updateResult.rows.length !== updates.length) throw new Error(failureMessage);
  return updateResult.rows.length;
}
