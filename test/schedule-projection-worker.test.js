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

function completeClaim(repository, input) {
  const task = repository.rows.get(`${input.businessDate}:${input.projectionType}`);
  if (!task || task.status !== "claimed" || task.generation !== input.generation || task.claimToken !== input.claimToken) {
    return { status: "stale" };
  }
  task.status = "succeeded";
  task.lastError = null;
  task.nextAttemptAt = null;
  task.claimToken = null;
  task.leaseUntil = null;
  return { status: "succeeded" };
}

test("投影 worker 将唯一 data_sheets 任务交给原子投影器，并保留基础设施重试", async () => {
  let current = new Date("2026-08-12T00:00:00.000Z");
  const repository = createProjectionRepository([
    { businessDate: "2026-08-12", projectionType: "data_sheets" },
    { businessDate: "2026-08-13", projectionType: "data_sheets" },
  ]);
  const calls = [];
  let failures = 1;
  const worker = createScheduleProjectionWorker({
    repository,
    now: () => current,
    createClaimToken: (() => {
      let index = 0;
      return () => `token-${++index}`;
    })(),
    baseRetryMs: 1_000,
    projector: {
      async projectDay(input) {
        calls.push(`${input.projectionType}:${input.businessDate}`);
        if (input.businessDate === "2026-08-13" && failures > 0) {
          failures -= 1;
          throw new Error("projection unavailable");
        }
        return completeClaim(repository, input);
      },
    },
  });

  const first = await worker.drain({ limit: 2 });
  assert.deepEqual(
    [first.succeeded, first.retrying, first.failed],
    [1, 1, 0]
  );
  assert.equal(repository.rows.get("2026-08-12:data_sheets").status, "succeeded");
  assert.equal(repository.rows.get("2026-08-13:data_sheets").status, "retrying");

  current = new Date("2026-08-12T00:00:01.000Z");
  const second = await worker.drain({ limit: 2 });
  assert.equal(second.succeeded, 1);
  assert.equal(repository.rows.get("2026-08-13:data_sheets").status, "succeeded");
  assert.deepEqual(calls, [
    "data_sheets:2026-08-12",
    "data_sheets:2026-08-13",
    "data_sheets:2026-08-13",
  ]);
});

test("投影 worker 恢复过期 lease，并拒绝旧 generation 覆盖新事实", async () => {
  let current = new Date("2026-08-12T00:00:00.000Z");
  const repository = createProjectionRepository([
    {
      businessDate: "2026-08-12",
      projectionType: "data_sheets",
      status: "claimed",
      claimToken: "crashed-worker",
      leaseUntil: new Date("2026-08-11T23:59:59.000Z"),
    },
    { businessDate: "2026-08-13", projectionType: "data_sheets" },
  ]);
  let replacesGeneration = true;
  const worker = createScheduleProjectionWorker({
    repository,
    now: () => current,
    createClaimToken: (() => {
      let index = 0;
      return () => `token-${++index}`;
    })(),
    projector: {
      async projectDay(input) {
        if (input.businessDate === "2026-08-13" && replacesGeneration) {
          replacesGeneration = false;
          const task = repository.rows.get("2026-08-13:data_sheets");
          task.generation += 1;
          task.status = "pending";
          task.claimToken = null;
          task.leaseUntil = null;
          return { status: "stale" };
        }
        return completeClaim(repository, input);
      },
    },
  });

  const first = await worker.drain({ limit: 2 });
  assert.equal(first.recovered, 1);
  assert.equal(first.stale, 1);
  assert.equal(repository.rows.get("2026-08-12:data_sheets").status, "succeeded");
  assert.equal(repository.rows.get("2026-08-13:data_sheets").status, "pending");
  assert.equal(repository.rows.get("2026-08-13:data_sheets").generation, 2);

  const second = await worker.drain({ limit: 2 });
  assert.equal(second.succeeded, 1);
  assert.equal(repository.rows.get("2026-08-13:data_sheets").status, "succeeded");
});

test("投影 worker 以有限退避收敛失败，人工重试开启新的 generation", async () => {
  const current = new Date("2026-08-12T00:00:00.000Z");
  const repository = createProjectionRepository([
    { businessDate: "2026-08-12", projectionType: "data_sheets" },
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
    projector: {
      async projectDay() { throw new Error("temporary failure"); },
    },
  });

  const result = await worker.drain({ limit: 5 });
  assert.deepEqual([result.retrying, result.failed], [1, 1]);
  const failed = repository.rows.get("2026-08-12:data_sheets");
  assert.equal(failed.status, "failed");
  assert.equal(failed.attemptCount, 2);

  const retried = await repository.retryProjectionTask({
    businessDate: "2026-08-12",
    projectionType: "data_sheets",
    now: current,
  });
  assert.equal(retried.status, "pending");
  assert.equal(retried.generation, 2);
  assert.equal(retried.attemptCount, 0);
});

test("投影 worker 对同一任务的保留事实只记录一条结构化告警", async () => {
  const repository = createProjectionRepository([
    { businessDate: "2026-08-12", projectionType: "data_sheets" },
  ]);
  const warnings = [];
  const worker = createScheduleProjectionWorker({
    repository,
    createClaimToken: () => "warning-token",
    onWarning(warning) {
      warnings.push(warning);
    },
    projector: {
      async projectDay(input) {
        return {
          ...completeClaim(repository, input),
          preserved: [
            { scheduleEntryId: 101, liveSheetId: 11, qianchuanSheetId: 21, facts: [] },
            { scheduleEntryId: 102, liveSheetId: 12, qianchuanSheetId: null, facts: [] },
          ],
        };
      },
    },
  });

  const result = await worker.drain({ limit: 1 });

  assert.equal(result.succeeded, 1);
  assert.deepEqual(warnings, [{
    event: "schedule_projection_preserved_facts",
    businessDate: "2026-08-12",
    projectionType: "data_sheets",
    generation: 1,
    preserved: [
      { scheduleEntryId: 101, liveSheetId: 11, qianchuanSheetId: 21, facts: [] },
      { scheduleEntryId: 102, liveSheetId: 12, qianchuanSheetId: null, facts: [] },
    ],
  }]);
});
