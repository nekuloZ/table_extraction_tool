const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { migrate } = require("../src/db/migrate");
const {
  createScheduleProjectionTaskRepository,
} = require("../src/db/repositories/schedule-projection-task-repository");
const {
  createScheduleProjectionWorker,
} = require("../src/services/schedule-projection-worker");
const { assertGateConnectionString } = require("./postgres-gate-harness");

function gateConnectionString() {
  return assertGateConnectionString(process.env.POSTGRES_GATE_URL);
}

function token(index) {
  return `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
}

async function insertTask(pool, {
  businessDate,
  projectionType,
  generation = 1,
  status = "pending",
  attemptCount = 0,
  nextAttemptAt = null,
  claimToken = null,
  leaseUntil = null,
}) {
  await pool.query(
    `
      INSERT INTO schedule_projection_tasks (
        business_date, projection_type, generation, status, attempt_count,
        next_attempt_at, claim_token, lease_until
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7::uuid, $8)
    `,
    [
      businessDate,
      projectionType,
      generation,
      status,
      attemptCount,
      nextAttemptAt,
      claimToken,
      leaseUntil,
    ]
  );
}

async function getTask(pool, businessDate, projectionType) {
  const result = await pool.query(
    `
      SELECT business_date, projection_type, generation, status, attempt_count,
             last_error, next_attempt_at, claim_token, lease_until
      FROM schedule_projection_tasks
      WHERE business_date = $1 AND projection_type = $2
    `,
    [businessDate, projectionType]
  );
  return result.rows[0] || null;
}

async function assertSchemaAndClaimCompetition(pool, repository) {
  const index = await pool.query(`
    SELECT indexname
    FROM pg_indexes
    WHERE tablename = 'schedule_projection_tasks'
      AND indexname = 'schedule_projection_tasks_claim_idx'
  `);
  assert.equal(index.rowCount, 1);

  await insertTask(pool, {
    businessDate: "2026-10-01",
    projectionType: "live",
  });
  const claims = await Promise.all([
    repository.claimNextProjectionTask({
      claimToken: token(1),
      now: new Date("2026-10-01T00:00:00.000Z"),
      leaseTtlSeconds: 60,
    }),
    repository.claimNextProjectionTask({
      claimToken: token(2),
      now: new Date("2026-10-01T00:00:00.000Z"),
      leaseTtlSeconds: 60,
    }),
  ]);
  assert.equal(claims.filter(Boolean).length, 1);
  const claimed = claims.find(Boolean);
  assert.equal(claimed.status, "claimed");
  assert.equal(claimed.attemptCount, 1);
  const completed = await repository.completeProjectionTask({
    businessDate: claimed.businessDate,
    projectionType: claimed.projectionType,
    generation: claimed.generation,
    claimToken: claimed.claimToken,
  });
  assert.ok(completed);
  assert.equal(completed.status, "succeeded");
}

async function assertLeaseRecoveryAndGenerationFencing(pool, repository) {
  const now = new Date("2026-10-02T00:00:00.000Z");
  await insertTask(pool, {
    businessDate: "2026-10-02",
    projectionType: "qianchuan",
    status: "claimed",
    attemptCount: 1,
    claimToken: token(3),
    leaseUntil: new Date("2026-10-01T23:59:59.000Z"),
  });
  const recovered = await repository.recoverExpiredProjectionTasks({ now });
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].status, "retrying");
  const reclaimed = await repository.claimNextProjectionTask({
    claimToken: token(4), now, leaseTtlSeconds: 60,
  });
  assert.equal(reclaimed.projectionType, "qianchuan");
  assert.equal(reclaimed.attemptCount, 2);
  assert.equal(
    (await repository.completeProjectionTask({
      businessDate: reclaimed.businessDate,
      projectionType: reclaimed.projectionType,
      generation: reclaimed.generation,
      claimToken: reclaimed.claimToken,
    })).status,
    "succeeded"
  );

  await insertTask(pool, {
    businessDate: "2026-10-03",
    projectionType: "live",
  });
  const oldClaim = await repository.claimNextProjectionTask({
    claimToken: token(5), now, leaseTtlSeconds: 60,
  });
  assert.equal(oldClaim.businessDate, "2026-10-03");
  await pool.query(
    `
      UPDATE schedule_projection_tasks
      SET generation = generation + 1,
          status = 'pending',
          claim_token = NULL,
          lease_until = NULL
      WHERE business_date = '2026-10-03' AND projection_type = 'live'
    `
  );
  const stale = await repository.completeProjectionTask({
    businessDate: oldClaim.businessDate,
    projectionType: oldClaim.projectionType,
    generation: oldClaim.generation,
    claimToken: token(5),
  });
  assert.equal(stale, null);
  const currentClaim = await repository.claimNextProjectionTask({
    claimToken: token(6), now, leaseTtlSeconds: 60,
  });
  const succeeded = await repository.completeProjectionTask({
    businessDate: currentClaim.businessDate,
    projectionType: currentClaim.projectionType,
    generation: currentClaim.generation,
    claimToken: token(6),
  });
  assert.equal(succeeded.status, "succeeded");
  assert.equal(succeeded.generation, 2);
}

async function assertWorkerIsolationBackoffAndManualRetry(pool, repository) {
  let current = new Date("2026-10-04T00:00:00.000Z");
  await insertTask(pool, { businessDate: "2026-10-04", projectionType: "live" });
  await insertTask(pool, { businessDate: "2026-10-04", projectionType: "qianchuan" });
  let qianchuanFailure = true;
  const calls = [];
  const worker = createScheduleProjectionWorker({
    repository,
    now: () => current,
    createClaimToken: (() => {
      let index = 20;
      return () => token(++index);
    })(),
    baseRetryMs: 1_000,
    projections: {
      live: { async ensureDay(date) { calls.push(`live:${date}`); } },
      qianchuan: {
        async ensureDay(date) {
          calls.push(`qianchuan:${date}`);
          if (qianchuanFailure) {
            qianchuanFailure = false;
            throw new Error("qianchuan temporary failure");
          }
        },
      },
    },
  });

  const first = await worker.drain({ limit: 2 });
  assert.deepEqual([first.succeeded, first.retrying], [1, 1]);
  assert.equal((await getTask(pool, "2026-10-04", "live")).status, "succeeded");
  assert.equal((await getTask(pool, "2026-10-04", "qianchuan")).status, "retrying");
  current = new Date("2026-10-04T00:00:01.000Z");
  assert.equal((await worker.drain({ limit: 2 })).succeeded, 1);
  assert.deepEqual(calls, [
    "live:2026-10-04",
    "qianchuan:2026-10-04",
    "qianchuan:2026-10-04",
  ]);

  await insertTask(pool, { businessDate: "2026-10-05", projectionType: "live" });
  const failingWorker = createScheduleProjectionWorker({
    repository,
    now: () => current,
    createClaimToken: (() => {
      let index = 40;
      return () => token(++index);
    })(),
    baseRetryMs: 0,
    maxAttempts: 2,
    projections: {
      live: { async ensureDay() { throw new Error("persistent failure"); } },
      qianchuan: { async ensureDay() {} },
    },
  });
  const failed = await failingWorker.drain({ limit: 2 });
  assert.equal(failed.failed, 1);
  const terminal = await getTask(pool, "2026-10-05", "live");
  assert.equal(terminal.status, "failed");
  assert.equal(Number(terminal.attempt_count), 2);

  const retried = await repository.retryProjectionTask({
    businessDate: "2026-10-05",
    projectionType: "live",
    now: current,
  });
  assert.equal(retried.status, "pending");
  assert.equal(retried.generation, 2);
  assert.equal(retried.attemptCount, 0);
}

async function main() {
  const pool = new Pool({ connectionString: gateConnectionString(), max: 5 });
  try {
    await migrate(pool);
    const repository = createScheduleProjectionTaskRepository(pool);
    await assertSchemaAndClaimCompetition(pool, repository);
    await assertLeaseRecoveryAndGenerationFencing(pool, repository);
    await assertWorkerIsolationBackoffAndManualRetry(pool, repository);
    console.log("Wave 1 schedule projection recovery PostgreSQL gate passed");
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  gateConnectionString,
  insertTask,
};
