const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createAccountIntervalRepository,
} = require("../src/db/repositories/account-interval-repository");

test("账号 guard 按稳定账号 ID 排序加锁并拒绝跨直播间重叠", async () => {
  const calls = [];
  const client = {
    async query(text, values) {
      calls.push({ text, values });
      if (text.includes("FROM schedule_entries")) {
        return {
          rows: [
            {
              id: 20,
              business_date: "2026-08-04",
              account_id: 7,
              start_minute: 600,
              end_minute: 720,
            },
          ],
        };
      }
      return { rows: [] };
    },
  };

  await assert.rejects(
    () => createAccountIntervalRepository(client).assertAvailable({
      scheduleEntries: [
        {
          business_date: "2026-08-04",
          account_id: 9,
          start_minute: 600,
          end_minute: 660,
        },
        {
          business_date: "2026-08-04",
          account_id: 7,
          start_minute: 660,
          end_minute: 780,
        },
      ],
    }),
    (error) => error.code === "ACCOUNT_INTERVAL_OVERLAP" && error.status === 409
  );

  const locks = calls
    .filter((call) => call.text.includes("pg_advisory_xact_lock"))
    .map((call) => call.values[0]);
  assert.deepEqual(locks, ["live-account:7", "live-account:9"]);
});

test("账号 guard 会读取同一来源排班的实际时段，避免实际改号后计划幽灵回归", async () => {
  const calls = [];
  const client = {
    async query(text, values) {
      calls.push({ text, values });
      if (text.includes("FROM schedule_entries")) {
        return {
          rows: [
            {
              id: 20,
              business_date: "2026-08-04",
              account_id: 9,
              start_minute: 600,
              end_minute: 720,
            },
          ],
        };
      }
      if (text.includes("FROM live_data_sheets")) {
        return {
          rows: [
            {
              id: 30,
              schedule_entry_id: 20,
              business_date: "2026-08-04",
              account_id: 3,
              start_minute: 600,
              end_minute: 720,
              actual_interval_confirmed_at: "2026-08-04T03:00:00.000Z",
            },
          ],
        };
      }
      return { rows: [] };
    },
  };

  await createAccountIntervalRepository(client).assertAvailable({
    scheduleEntries: [
      {
        business_date: "2026-08-04",
        account_id: 9,
        start_minute: 600,
        end_minute: 720,
      },
    ],
  });

  const actualQuery = calls.find((call) => call.text.includes("FROM live_data_sheets"));
  assert.ok(actualQuery.values[4].includes(20));
});
