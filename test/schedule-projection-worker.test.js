const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createScheduleProjectionWorker,
} = require("../src/services/schedule-projection-worker");

function clone(task) {
  return task ? { ...task } : null;
}

function createProjectionRepository(tasks) {
  const rows = new Map(
    tasks.map((task) => [
      `${task.businessDate}:${task.projectionType}`,
      {
        generation: 1,
        status: "pending",
        attemptCount: 0,
        lastError: null,
        nextAttemptAt: null,
        claimToken: null,
        leaseUntil: null,
        ...task,
      },
    ])
  );
  const keyOf = ({ businessDate, projectionType }) => `${businessDate}:${projectionType}`;

  return {
    rows,
    async recoverExpiredProjectionTasks({ now }) {
      const recovered = [];
      for (const task of rows.values()) {
        if (task.status !== "claimed" || !task.leaseUntil || task.leaseUntil > now) continue;
        task.status = "retrying";
        task.claimToken = null;
        task.leaseUntil = null;
        task.nextAttemptAt = now;
        task.lastError ||= "projection lease expired";
        recovered.push(clone(task));
      }
      return recovered;
    },
    async claimNextProjectionTask({ claimToken, now, leaseTtlSeconds }) {
      const candidates = [...rows.values()]
        .filter((task) => task.status === "pending" || (
          task.status === "retrying" && (!task.nextAttemptAt || task.nextAttemptAt <= now)
        ))
        .sort((left, right) => keyOf(left).localeCompare(keyOf(right)));
      const task = candidates[0];
      if (!task) return null;
      task.status = "claimed";
      task.claimToken = claimToken;
      task.leaseUntil = new Date(now.getTime() + leaseTtlSeconds * 1000);
      task.attemptCount += 1;
      return clone(task);
    },
    async completeProjectionTask(input) {
      const task = rows.get(keyOf(input));
      if (!task || task.status !== "claimed" || task.generation !== input.generation || task.claimToken !== input.claimToken) {
        return null;
      }
      task.status = "succeeded";
      task.lastError = null;
      task.nextAttemptAt = null;
      task.claimToken = null;
      task.leaseUntil = null;
      return clone(task);
    },
    async failProjectionTask(input) {
      const task = rows.get(keyOf(input));
      if (!task || task.status !== "claimed" || task.generation !== input.generation || task.claimToken !== input.claimToken) {
        return null;
      }
      task.status = input.status;
      task.lastError = input.errorMessage;
      task.nextAttemptAt = input.nextAttemptAt;
      task.claimToken = null;
      task.leaseUntil = null;
      return clone(task);
    },
    async retryProjectionTask({ businessDate, projectionType, now }) {
      const task = rows.get(`${businessDate}:${projectionType}`);
      if (!task || !["retrying", "failed"].includes(task.status)) return null;
      task.status = "pending";
      task.generation += 1;
      task.attemptCount = 0;
      task.lastError = null;
      task.nextAttemptAt = now;
      return clone(task);
    },
  };
}

test("投影 worker 将 live 与 qianchuan 独立完成和重试", async () => {
  let current = new Date("2026-08-12T00:00:00.000Z");
  const repository = createProjectionRepository([
    { businessDate: "2026-08-12", projectionType: "live" },
    { businessDate: "2026-08-12", projectionType: "qianchuan" },
  ]);
  const calls = [];
  let qianchuanFailures = 1;
  const worker = createScheduleProjectionWorker({
    repository,
    now: () => current,
    createClaimToken: (() => {
      let index = 0;
      return () => `token-${++index}`;
    })(),
    baseRetryMs: 1_000,
    projections: {
      live: { async ensureDay(date) { calls.push(`live:${date}`); } },
      qianchuan: {
        async ensureDay(date) {
          calls.push(`qianchuan:${date}`);
          if (qianchuanFailures > 0) {
            qianchuanFailures -= 1;
            throw new Error("qianchuan unavailable");
          }
        },
      },
    },
  });

  const first = await worker.drain({ limit: 2 });
  assert.deepEqual(
    [first.succeeded, first.retrying, first.failed],
    [1, 1, 0]
  );
  assert.equal(repository.rows.get("2026-08-12:live").status, "succeeded");
  assert.equal(repository.rows.get("2026-08-12:qianchuan").status, "retrying");

  current = new Date("2026-08-12T00:00:01.000Z");
  const second = await worker.drain({ limit: 2 });
  assert.equal(second.succeeded, 1);
  assert.equal(repository.rows.get("2026-08-12:qianchuan").status, "succeeded");
  assert.deepEqual(calls, [
    "live:2026-08-12",
    "qianchuan:2026-08-12",
    "qianchuan:2026-08-12",
  ]);
});

test("投影 worker 恢复过期 lease，并拒绝旧 generation 覆盖新事实", async () => {
  let current = new Date("2026-08-12T00:00:00.000Z");
  const repository = createProjectionRepository([
    {
      businessDate: "2026-08-12",
      projectionType: "live",
      status: "claimed",
      claimToken: "crashed-worker",
      leaseUntil: new Date("2026-08-11T23:59:59.000Z"),
    },
    { businessDate: "2026-08-12", projectionType: "qianchuan" },
  ]);
  let replacesGeneration = true;
  const worker = createScheduleProjectionWorker({
    repository,
    now: () => current,
    createClaimToken: (() => {
      let index = 0;
      return () => `token-${++index}`;
    })(),
    projections: {
      live: { async ensureDay() {} },
      qianchuan: {
        async ensureDay() {
          if (!replacesGeneration) return;
          replacesGeneration = false;
          const task = repository.rows.get("2026-08-12:qianchuan");
          task.generation += 1;
          task.status = "pending";
          task.claimToken = null;
          task.leaseUntil = null;
        },
      },
    },
  });

  const first = await worker.drain({ limit: 2 });
  assert.equal(first.recovered, 1);
  assert.equal(first.stale, 1);
  assert.equal(repository.rows.get("2026-08-12:live").status, "succeeded");
  assert.equal(repository.rows.get("2026-08-12:qianchuan").status, "pending");
  assert.equal(repository.rows.get("2026-08-12:qianchuan").generation, 2);

  const second = await worker.drain({ limit: 2 });
  assert.equal(second.succeeded, 1);
  assert.equal(repository.rows.get("2026-08-12:qianchuan").status, "succeeded");
});

test("投影 worker 以有限退避收敛失败，人工重试开启新的 generation", async () => {
  const current = new Date("2026-08-12T00:00:00.000Z");
  const repository = createProjectionRepository([
    { businessDate: "2026-08-12", projectionType: "live" },
  ]);
  const worker = createScheduleProjectionWorker({
    repository,
    now: () => current,
    createClaimToken: (() => {
      let index = 0;
      return () => `token-${++index}`;
    })(),
    baseRetryMs: 0,
    maxAttempts: 2,
    projections: {
      live: { async ensureDay() { throw new Error("temporary failure"); } },
      qianchuan: { async ensureDay() {} },
    },
  });

  const result = await worker.drain({ limit: 5 });
  assert.deepEqual([result.retrying, result.failed], [1, 1]);
  const failed = repository.rows.get("2026-08-12:live");
  assert.equal(failed.status, "failed");
  assert.equal(failed.attemptCount, 2);

  const retried = await repository.retryProjectionTask({
    businessDate: "2026-08-12",
    projectionType: "live",
    now: current,
  });
  assert.equal(retried.status, "pending");
  assert.equal(retried.generation, 2);
  assert.equal(retried.attemptCount, 0);
});
