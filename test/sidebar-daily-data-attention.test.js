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
    needsAttention: true,
    liveIncompleteCount: 1,
    qianchuanIncompleteCount: 2,
    label: "今日数据待补：直播 1 场，千川 2 场",
  });
});

test("当天没有数据单或全部处理完时不显示提醒", async () => {
  const { buildDailyDataAttention } = await import(pathToFileURL(modelPath).href);

  assert.equal(buildDailyDataAttention({}).needsAttention, false);
  assert.deepEqual(
    buildDailyDataAttention({
      liveSheets: [{ status: "completed" }, { status: "not_started" }],
      qianchuanSheets: [{ status: "completed" }],
    }),
    {
      needsAttention: false,
      liveIncompleteCount: 0,
      qianchuanIncompleteCount: 0,
      label: "今日直播与千川数据已填满",
    }
  );
});
