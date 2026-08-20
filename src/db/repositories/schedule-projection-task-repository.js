const { withTransaction } = require("./transaction");

const PROJECTION_TYPES = new Set(["data_sheets"]);
const FACTUAL_CONFLICT_CODE = "SHEET_PROJECTION_FACTUAL_CONFLICT";

function normalizeBusinessDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return [
      value.getFullYear(),
      String(value.getMonth() + 1).padStart(2, "0"),
      String(value.getDate()).padStart(2, "0"),
    ].join("-");
  }
  return String(value || "").slice(0, 10);
}

function serializeTask(row) {
  if (!row) return null;
  return {
    businessDate: normalizeBusinessDate(row.business_date ?? row.businessDate),
    projectionType: String(row.projection_type ?? row.projectionType ?? ""),
    generation: Number(row.generation ?? 1),
    status: String(row.status || "pending"),
    attemptCount: Number(row.attempt_count ?? row.attemptCount ?? 0),
    lastError: row.last_error ?? row.lastError ?? null,
    lastErrorCode: row.last_error_code ?? row.lastErrorCode ?? null,
    lastErrorDetails: row.last_error_details ?? row.lastErrorDetails ?? null,
    nextAttemptAt: row.next_attempt_at ?? row.nextAttemptAt ?? null,
    claimToken: row.claim_token ?? row.claimToken ?? null,
    leaseUntil: row.lease_until ?? row.leaseUntil ?? null,
  };
}

function requireProjectionType(value) {
  const projectionType = String(value || "").trim();
  if (!PROJECTION_TYPES.has(projectionType)) {
    throw new Error("schedule projection requires a known projectionType");
  }
  return projectionType;
}

function createScheduleProjectionTaskRepository(pool) {
  return {
    async listProjectionTasks({ start = null, end = null } = {}) {
      const result = await pool.query(
        `
          SELECT *
          FROM schedule_projection_tasks
          WHERE ($1::date IS NULL OR business_date >= $1::date)
            AND ($2::date IS NULL OR business_date <= $2::date)
          ORDER BY business_date, projection_type
        `,
        [start, end]
      );
      return result.rows.map(serializeTask);
    },

    async getProjectionTask({ businessDate, projectionType }) {
      const result = await pool.query(
        `
          SELECT *
          FROM schedule_projection_tasks
          WHERE business_date = $1 AND projection_type = $2
        `,
        [businessDate, requireProjectionType(projectionType)]
      );
      return serializeTask(result.rows[0]);
    },

    async recoverExpiredProjectionTasks({ now = new Date() } = {}) {
      const result = await pool.query(
        `
          UPDATE schedule_projection_tasks
          SET status = 'retrying',
              claim_token = NULL,
              lease_until = NULL,
              next_attempt_at = $1::timestamptz,
              last_error = COALESCE(last_error, 'projection lease expired'),
              last_error_code = COALESCE(last_error_code, 'PROJECTION_LEASE_EXPIRED'),
              updated_at = NOW()
          WHERE status = 'claimed'
            AND lease_until IS NOT NULL
            AND lease_until <= $1::timestamptz
          RETURNING *
        `,
        [now]
      );
      return result.rows.map(serializeTask);
    },

    async claimNextProjectionTask({
      claimToken,
      now = new Date(),
      leaseTtlSeconds = 300,
    } = {}) {
      if (!claimToken) throw new Error("schedule projection claim token is required");
      const result = await withTransaction(pool, async (client) => {
        const claimed = await client.query(
          `
            WITH candidate AS (
              SELECT business_date, projection_type
              FROM schedule_projection_tasks
              WHERE status = 'pending'
                 OR (
                   status = 'retrying'
                   AND (next_attempt_at IS NULL OR next_attempt_at <= $1::timestamptz)
                 )
              ORDER BY next_attempt_at NULLS FIRST, business_date, projection_type
              FOR UPDATE SKIP LOCKED
              LIMIT 1
            )
            UPDATE schedule_projection_tasks task
            SET status = 'claimed',
                claim_token = $2::uuid,
                lease_until = $1::timestamptz + ($3::integer * INTERVAL '1 second'),
                attempt_count = task.attempt_count + 1,
                updated_at = NOW()
            FROM candidate
            WHERE task.business_date = candidate.business_date
              AND task.projection_type = candidate.projection_type
            RETURNING task.*
          `,
          [now, claimToken, leaseTtlSeconds]
        );
        return claimed.rows[0] || null;
      });
      return serializeTask(result);
    },

    async completeProjectionTask({
      businessDate,
      projectionType,
      generation,
      claimToken,
    }) {
      const result = await pool.query(
        `
          UPDATE schedule_projection_tasks
          SET status = 'succeeded',
              last_error = NULL,
              last_error_code = NULL,
              last_error_details = NULL,
              next_attempt_at = NULL,
              claim_token = NULL,
              lease_until = NULL,
              updated_at = NOW()
          WHERE business_date = $1
            AND projection_type = $2
            AND generation = $3
            AND status = 'claimed'
            AND claim_token = $4::uuid
          RETURNING *
        `,
        [businessDate, requireProjectionType(projectionType), generation, claimToken]
      );
      return serializeTask(result.rows[0]);
    },

    async failProjectionTask({
      businessDate,
      projectionType,
      generation,
      claimToken,
      status,
      errorMessage,
      errorCode = null,
      errorDetails = null,
      nextAttemptAt = null,
    }) {
      if (!["retrying", "failed", "blocked"].includes(status)) {
        throw new Error("schedule projection failure requires retrying, failed, or blocked status");
      }
      const result = await pool.query(
        `
          UPDATE schedule_projection_tasks
          SET status = $5,
               last_error = $6,
               last_error_code = $7,
               last_error_details = $8::jsonb,
               next_attempt_at = $9::timestamptz,
              claim_token = NULL,
              lease_until = NULL,
              updated_at = NOW()
          WHERE business_date = $1
            AND projection_type = $2
            AND generation = $3
            AND status = 'claimed'
            AND claim_token = $4::uuid
          RETURNING *
        `,
        [
          businessDate,
          requireProjectionType(projectionType),
          generation,
          claimToken,
          status,
          String(errorMessage || "projection failed").slice(0, 500),
          errorCode ? String(errorCode).slice(0, 100) : null,
          errorDetails ? JSON.stringify(errorDetails) : null,
          nextAttemptAt,
        ]
      );
      return serializeTask(result.rows[0]);
    },

    async retryProjectionTask({ businessDate, projectionType, now = new Date() }) {
      const result = await pool.query(
        `
          UPDATE schedule_projection_tasks
          SET status = 'pending',
              generation = generation + 1,
              attempt_count = 0,
              last_error = NULL,
              last_error_code = NULL,
              last_error_details = NULL,
              next_attempt_at = $3::timestamptz,
              claim_token = NULL,
              lease_until = NULL,
              updated_at = NOW()
          WHERE business_date = $1
            AND projection_type = $2
            AND status IN ('retrying', 'failed')
          RETURNING *
        `,
        [businessDate, requireProjectionType(projectionType), now]
      );
      return serializeTask(result.rows[0]);
    },

    async retryBlockedFactualProjectionTask({
      businessDate,
      projectionType,
      generation,
      now = new Date(),
    }) {
      const result = await pool.query(
        `
          UPDATE schedule_projection_tasks
          SET status = 'pending',
              generation = generation + 1,
              attempt_count = 0,
              last_error = NULL,
              last_error_code = NULL,
              last_error_details = NULL,
              next_attempt_at = $5::timestamptz,
              claim_token = NULL,
              lease_until = NULL,
              updated_at = NOW()
          WHERE business_date = $1
            AND projection_type = $2
            AND generation = $3
            AND status = 'blocked'
            AND last_error_code = $4
          RETURNING *
        `,
        [
          businessDate,
          requireProjectionType(projectionType),
          generation,
          FACTUAL_CONFLICT_CODE,
          now,
        ]
      );
      return serializeTask(result.rows[0]);
    },
  };
}

module.exports = {
  FACTUAL_CONFLICT_CODE,
  PROJECTION_TYPES,
  createScheduleProjectionTaskRepository,
  serializeTask,
};
