const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const modelPath = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "hooks",
  "dailyDataAttention.js"
);

test("当天数据提醒按直播与千川既有完成状态统计", async () => {
  const { buildDailyDataAttention } = await import(pathToFileURL(modelPath).href);
  const attention = buildDailyDataAttention({
    liveSheets: [
      { status: "completed" },
      { status: "not_started" },
      { status: "needs_review" },
    ],
    qianchuanSheets: [
      { status: "completed" },
      { status: "pending" },
      { status: "failed" },
    ],
  });

  assert.deepEqual(attention, {
    live: {
      needsAttention: true,
      incompleteCount: 1,
      label: "今日直播数据待补 1 场",
    },
    qianchuan: {
      needsAttention: true,
      incompleteCount: 2,
      label: "今日千川数据待补 2 场",
    },
  });
});

test("当天没有数据单或全部处理完时不显示提醒", async () => {
  const { buildDailyDataAttention } = await import(pathToFileURL(modelPath).href);

  assert.deepEqual(
    buildDailyDataAttention({
      liveSheets: [{ status: "completed" }, { status: "not_started" }],
      qianchuanSheets: [{ status: "completed" }],
    }),
    {
      live: {
        needsAttention: false,
        incompleteCount: 0,
        label: "今日直播数据已填满",
      },
      qianchuan: {
        needsAttention: false,
        incompleteCount: 0,
        label: "今日千川数据已填满",
      },
    }
  );
});

test("直播与千川导航提醒互不影响", async () => {
  const { buildDailyDataAttention } = await import(pathToFileURL(modelPath).href);
  const attention = buildDailyDataAttention({
    liveSheets: [{ status: "completed" }],
    qianchuanSheets: [{ status: "pending" }],
  });

  assert.equal(attention.live.needsAttention, false);
  assert.equal(attention.qianchuan.needsAttention, true);
});
