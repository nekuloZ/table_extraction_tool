const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const modulePath = path.join(
  __dirname,
  "..",
  "public",
  "schedule-timeline.js"
);

test("时间轴工具以 5 分钟吸附并限制在一天内", () => {
  assert.equal(fs.existsSync(modulePath), true);
  if (!fs.existsSync(modulePath)) return;

  const { snapMinute } = require(modulePath);
  assert.equal(snapMinute(62), 60);
  assert.equal(snapMinute(63), 65);
  assert.equal(snapMinute(-10), 0);
  assert.equal(snapMinute(1500), 1440);
});

test("时间轴布局按一天 1440 分钟计算位置", () => {
  assert.equal(fs.existsSync(modulePath), true);
  if (!fs.existsSync(modulePath)) return;

  const { entryLayout } = require(modulePath);
  assert.deepEqual(entryLayout({ startMinute: 360, endMinute: 720 }), {
    topPercent: 25,
    heightPercent: 25,
  });
});

test("竖向时间轴根据指针纵坐标换算分钟", () => {
  const { pointerMinute } = require(modulePath);

  assert.equal(
    pointerMinute(460, { top: 100, height: 1440 }),
    360
  );
});
