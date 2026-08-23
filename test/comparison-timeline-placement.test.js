const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const moduleUrl = pathToFileURL(
  path.join(__dirname, "..", "frontend", "dashboard", "src", "comparison", "timelinePlacement.js")
).href;

test("verified 且有效的实际时段才返回时间轴比例位置", async () => {
  const { buildTimelinePlacement } = await import(moduleUrl);
  assert.deepEqual(buildTimelinePlacement({
    startMinute: 16 * 60,
    endMinute: 22 * 60 + 30,
    timeEvidenceStatus: "verified",
  }), { kind: "proportional", left: 50, width: 32.5 });
});

test("待核验、无效和超轴时段不裁切为比例块", async () => {
  const { buildTimelinePlacement } = await import(moduleUrl);
  assert.deepEqual(buildTimelinePlacement({
    startMinute: 960,
    endMinute: 1080,
    timeEvidenceStatus: "pending",
  }), { kind: "status", status: "pending", label: "实际时段待核验" });
  assert.equal(buildTimelinePlacement({
    startMinute: 300,
    endMinute: 480,
    timeEvidenceStatus: "verified",
  }).status, "out_of_range");
  assert.equal(buildTimelinePlacement({
    startMinute: 960,
    endMinute: 960,
    timeEvidenceStatus: "verified",
  }).status, "invalid");
});
