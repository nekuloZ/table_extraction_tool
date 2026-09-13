const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");
const timelineUrl = pathToFileURL(path.join(__dirname, "..", "frontend/dashboard/src/sheets/accountTimeline.js")).href;

test("凌晨场次不再被固定的 06:00 起点排除", async () => {
  const { buildSheetTimelineAxis, buildSheetTimelinePlacement } = await import(timelineUrl);
  const sheet = { startMinute: 180, endMinute: 420 };
  const axis = buildSheetTimelineAxis([sheet]);
  assert.deepEqual(axis, { startMinute: 180, endMinute: 420 });
  assert.deepEqual(buildSheetTimelinePlacement(sheet, axis), { kind: "proportional", left: 0, width: 100 });
});

test("整点向外取整、跨日不猜测，卡片保留真实分钟比例", async () => {
  const { buildSheetTimelineAxis, buildSheetTimelinePlacement, buildSheetTimelineTicks } = await import(timelineUrl);
  const sheet = { startMinute: 200, endMinute: 1570 };
  const axis = buildSheetTimelineAxis([sheet]);
  assert.deepEqual(axis, { startMinute: 180, endMinute: 1620 });
  assert.equal(buildSheetTimelinePlacement(sheet, axis).left, 20 / 1440 * 100);
  const { ticks, labelTicks } = buildSheetTimelineTicks(axis);
  assert.equal(ticks[0], 180);
  assert.equal(ticks.at(-1), 1620);
  assert.ok(ticks.every((minute, index) => index === 0 || minute - ticks[index - 1] === 15));
  assert.equal(labelTicks[0], 180);
  assert.equal(labelTicks.at(-1), 1620);
  assert.deepEqual(buildSheetTimelinePlacement({ startMinute: 1380, endMinute: 420 }, axis), { kind: "status", label: "时段待确认" });
});

test("共同范围包含计划与早开延播，但计划不覆盖实际卡片时间", async () => {
  const { buildSheetTimelineAxis, buildSheetTimelinePlacement } = await import(timelineUrl);
  const sheets = [
    { startMinute: 180, endMinute: 450, plannedStartMinute: 240, plannedEndMinute: 420 },
    { startMinute: 1400, endMinute: 1860, scheduleContext: { start_minute: 1380, end_minute: 1800 } },
  ];
  const axis = buildSheetTimelineAxis(sheets);
  assert.deepEqual(axis, { startMinute: 180, endMinute: 1860 });
  assert.equal(buildSheetTimelinePlacement(sheets[0], axis).width, 270 / 1680 * 100);
  assert.deepEqual(buildSheetTimelineAxis([{ startMinute: 480, endMinute: 600, plannedStartMinute: 420, plannedEndMinute: 660 }]), { startMinute: 420, endMinute: 660 });
});

test("缺失和非法时间不能被转换为零点或污染范围", async () => {
  const { buildSheetTimelineAxis, buildSheetTimelinePlacement, timelinePosition, buildSheetTimelineTicks } = await import(timelineUrl);
  const axis = { startMinute: 0, endMinute: 2880 };
  for (const value of [null, undefined, "", " ", false, true, NaN, Infinity, -1, 0.5, 2881]) {
    assert.equal(timelinePosition(value, axis), null);
    assert.equal(buildSheetTimelinePlacement({ startMinute: value, endMinute: 2880 }, axis).kind, "status");
    assert.equal(buildSheetTimelineAxis([{ startMinute: value, endMinute: 2880, plannedStartMinute: 0, plannedEndMinute: 600 }]), null);
  }
  assert.equal(timelinePosition(0, axis), 0);
  assert.equal(timelinePosition("2880", axis), 100);
  assert.equal(buildSheetTimelineAxis([]), null);
  assert.deepEqual(buildSheetTimelineTicks(null), { ticks: [], labelTicks: [] });
  assert.equal(buildSheetTimelinePlacement({ startMinute: 400, endMinute: 400 }, axis).kind, "status");
});

test("跨度延长增加最小宽度；短场次不伪造时长，日期切换重新计算", async () => {
  const { buildSheetTimelineAxis, buildSheetTimelinePlacement, sheetTimelineMinWidth, buildSheetTimelineTicks } = await import(timelineUrl);
  const long = buildSheetTimelineAxis([{ startMinute: 0, endMinute: 2880 }]);
  const short = buildSheetTimelineAxis([{ startMinute: 185, endMinute: 190 }]);
  assert.equal(sheetTimelineMinWidth(long), 1728);
  assert.equal(sheetTimelineMinWidth(short), 720);
  assert.deepEqual(short, { startMinute: 180, endMinute: 240 });
  assert.deepEqual(buildSheetTimelineTicks(short).labelTicks, [180, 240]);
  assert.equal(buildSheetTimelinePlacement({ startMinute: 0, endMinute: 1 }, long).width, 100 / 2880);
});

test("红线使用动态轴和上海业务日期，历史空值不是零点", async () => {
  const { currentTimelineMinute, timelinePosition } = await import(timelineUrl);
  const axis = { startMinute: 0, endMinute: 1860 };
  assert.equal(currentTimelineMinute("2026-09-04", new Date("2026-09-03T19:30:00Z"), axis), 210);
  assert.equal(currentTimelineMinute("2026-09-04", new Date("2026-09-04T22:30:00Z"), axis), 1830);
  assert.equal(currentTimelineMinute("2026-09-04", new Date("2026-09-05T00:00:00Z"), axis), null);
  assert.equal(currentTimelineMinute("2026-09-04", new Date("2026-09-07T00:00:00Z"), axis), null);
  assert.equal(timelinePosition(null, axis), null);
  assert.equal(currentTimelineMinute("2026-09-04", new Date("2026-09-04T00:00:00Z"), null), null);
});
