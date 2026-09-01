const assert = require("node:assert/strict");
const test = require("node:test");

const {
  effectiveAccountIntervals,
  findAccountIntervalConflict,
} = require("../src/domain/effective-account-interval");

test("确认的实际时段替代整场计划，并按跨日绝对时间参与账号冲突", () => {
  const effective = effectiveAccountIntervals({
    scheduleEntries: [
      {
        id: 1,
        business_date: "2026-08-04",
        account_id: 17,
        start_minute: 1320,
        end_minute: 1500,
      },
    ],
    actualSheets: [
      {
        id: 8,
        schedule_entry_id: 1,
        business_date: "2026-08-04",
        account_id: 17,
        start_minute: 1320,
        end_minute: 1470,
        actual_interval_confirmed_at: "2026-08-04T15:00:00.000Z",
      },
    ],
  });

  assert.equal(effective.length, 1);
  assert.equal(effective[0].basis, "actual");
  const conflict = findAccountIntervalConflict(effective, effectiveAccountIntervals({
      scheduleEntries: [
        {
          id: 2,
          business_date: "2026-08-05",
          account_id: 17,
          start_minute: 0,
          end_minute: 60,
        },
      ],
    }));
  assert.equal(conflict.existing.basis, "actual");
  assert.equal(conflict.proposed.basis, "schedule");
});

test("数据库读取的 schedule_date 同样参与稳定账号时段计算", () => {
  const planned = effectiveAccountIntervals({
    scheduleEntries: [{
      id: 19,
      schedule_date: "2026-09-01",
      account_id: 17,
      start_minute: 600,
      end_minute: 660,
    }],
  });
  const proposed = effectiveAccountIntervals({
    scheduleEntries: [{
      schedule_date: "2026-09-01",
      account_id: 17,
      start_minute: 630,
      end_minute: 690,
    }],
  });

  assert.equal(planned.length, 1);
  assert.equal(findAccountIntervalConflict(planned, proposed).existing.id, 19);
});

test("PostgreSQL DATE 被驱动转换为 Date 后仍按上海自然日参与冲突判断", () => {
  const planned = effectiveAccountIntervals({
    scheduleEntries: [{
      id: 20,
      schedule_date: new Date("2026-08-31T16:00:00.000Z"),
      account_id: 17,
      start_minute: 600,
      end_minute: 660,
    }],
  });
  const proposed = effectiveAccountIntervals({
    scheduleEntries: [{
      business_date: "2026-09-01",
      account_id: 17,
      start_minute: 630,
      end_minute: 690,
    }],
  });

  assert.equal(findAccountIntervalConflict(planned, proposed).existing.id, 20);
});

test("未确认实际和无稳定账号的历史行不会覆盖或自动参与匹配", () => {
  const planned = {
    id: 1,
    business_date: "2026-08-04",
    account_id: 17,
    start_minute: 600,
    end_minute: 720,
  };
  const effective = effectiveAccountIntervals({
    scheduleEntries: [planned],
    actualSheets: [
      {
        id: 8,
        schedule_entry_id: 1,
        business_date: "2026-08-04",
        account_id: 17,
        start_minute: 600,
        end_minute: 660,
      },
      {
        id: 9,
        business_date: "2026-08-04",
        account_name: "旧账号",
        start_minute: 600,
        end_minute: 720,
        actual_interval_confirmed_at: "2026-08-04T03:00:00.000Z",
      },
    ],
  });

  assert.deepEqual(effective.map((interval) => interval.basis), ["schedule"]);
});

test("同一批待写入时段也会拒绝同账号重叠", () => {
  const proposed = effectiveAccountIntervals({
    scheduleEntries: [
      {
        business_date: "2026-08-04",
        account_id: 17,
        start_minute: 600,
        end_minute: 720,
      },
      {
        business_date: "2026-08-04",
        account_id: 17,
        start_minute: 660,
        end_minute: 780,
      },
    ],
  });

  const conflict = findAccountIntervalConflict([], proposed);
  assert.equal(conflict.proposed.accountId, 17);
  assert.equal(conflict.existing.start, proposed[0].start);
});
