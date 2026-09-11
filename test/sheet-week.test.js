const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

test("周视图按账号ID读取当前名称，改名刷新且不改历史数据或归属", async () => {
  const { resolveWeekAccountNames, buildSheetWeekAccountTabs } = await import(modelUrl);
  const days = [{ businessDate: "2026-09-07", sheets: [
    { id: 11, accountId: 1, accountName: "大号" },
    { id: 12, accountId: "6", accountName: "大号" },
    { id: 13, accountName: "旧账号", roomName: "旧房间" },
  ] }];
  const accounts = [{ id: 1, displayName: "吹风机大号" }, { id: 6, displayName: "水泵大号" }, { id: 9, displayName: "无线水泵工厂店" }];
  const resolved = resolveWeekAccountNames(days, accounts);
  assert.deepEqual(resolved[0].sheets.map(s => s.accountName), ["吹风机大号", "水泵大号", "旧账号"]);
  assert.deepEqual(resolved[0].sheets.map(s => s.id), [11, 12, 13]);
  assert.equal(buildSheetWeekAccountTabs(resolved).length, 3);
  assert.equal(days[0].sheets[0].accountName, "大号");
  accounts[0].displayName = "正式新名称";
  assert.equal(resolveWeekAccountNames(days, accounts)[0].sheets[0].accountName, "正式新名称");
  assert.equal(resolveWeekAccountNames(days, [])[0].sheets[0].accountName, "账号 #1（名称未确认）");
});

const modelUrl = pathToFileURL(
  path.join(
    __dirname,
    "..",
    "frontend",
    "dashboard",
    "src",
    "lib",
    "sheet-week.js"
  )
).href;

test("直播周视图按正式账号跨直播间筛选，保留七天及失败状态", async () => {
  const { buildLiveDataWeekAccountTabs, filterLiveDataWeekByAccount } = await import(
    pathToFileURL(path.join(__dirname, "../frontend/dashboard/src/live-data/lib/sheets.js")).href
  );
  const days = Array.from({ length: 7 }, (_, index) => ({
    businessDate: `2026-09-${String(7 + index).padStart(2, "0")}`, sheets: [],
  }));
  days[0].sheets = [
    { id: 1, accountId: 2, accountName: "水泵小号", roomName: "水泵1组" },
    { id: 2, accountId: 3, accountName: "水泵小号", roomName: "水泵1组" },
    { id: 3, accountId: 2, accountName: "水泵小号", status: "not_started" },
  ];
  days[1].sheets = [
    { id: 4, accountId: "2", accountName: "水泵小号", roomName: "水泵2组" },
    { id: 5, accountName: "水泵小号", roomName: "旧房间" },
  ];
  const week = { startDate: "2026-09-07", days, failedDates: ["2026-09-10"] };
  const tabs = buildLiveDataWeekAccountTabs(days);
  assert.equal(tabs.length, 3);
  assert.ok(tabs.every((tab) => tab.key && tab.label !== "全部账号"));
  assert.equal(tabs.find((tab) => tab.key === "account:2").count, 2);
  assert.equal(tabs.find((tab) => tab.key === "account:3").count, 1);
  const filtered = filterLiveDataWeekByAccount(week, "account:2");
  assert.deepEqual(filtered.days.map((day) => day.sheets.map((sheet) => sheet.id)), [[1], [4], [], [], [], [], []]);
  assert.deepEqual(filtered.failedDates, week.failedDates);
  assert.equal(days[0].sheets.length, 3);
  assert.equal(filterLiveDataWeekByAccount(week).days.flatMap((day) => day.sheets).length, 0);
  assert.equal(filterLiveDataWeekByAccount(week, "account:999").days.flatMap((day) => day.sheets).length, 0);
  assert.deepEqual(buildLiveDataWeekAccountTabs([]), []);
});

test("共享账号周视图不混排账号，按开始时间排序并保留千川状态", async () => {
  const { buildSheetWeekAccountTabs, filterSheetWeekByAccount } = await import(modelUrl);
  const sheets = [
    { id: 3, accountId: 2, accountName: "水泵小号", startMinute: 1200, endMinute: 1500 },
    { id: 2, accountId: 1, accountName: "水泵大号", startMinute: 600 },
    { id: 1, accountId: 2, accountName: "水泵小号", startMinute: 600, status: "not_started" },
  ];
  const week = { days: [{ businessDate: "2026-09-09", sheets }], failedDates: [] };
  assert.ok(buildSheetWeekAccountTabs(week.days).every((tab) => tab.key));
  assert.deepEqual(filterSheetWeekByAccount(week).days[0].sheets, []);
  assert.deepEqual(filterSheetWeekByAccount(week, "account:2").days[0].sheets.map((s) => s.id), [1, 3]);
  assert.equal(filterSheetWeekByAccount(week, "account:2").days[0].sheets[1].endMinute, 1500);
  assert.deepEqual(sheets.map((s) => s.id), [3, 2, 1]);
});

test("数据单周视图固定按周一至周日生成，并可按直播间筛选", async () => {
  const {
    buildSheetWeekDates,
    buildSheetWeekRoomTabs,
    filterSheetWeekByRoom,
    summarizeSheetWeek,
  } = await import(modelUrl);
  const dates = buildSheetWeekDates("2026-07-24");

  assert.deepEqual(dates, [
    "2026-07-20",
    "2026-07-21",
    "2026-07-22",
    "2026-07-23",
    "2026-07-24",
    "2026-07-25",
    "2026-07-26",
  ]);
  assert.deepEqual(
    summarizeSheetWeek([
      {
        sheets: [
          { id: 1, status: "completed" },
          { id: 2, status: "pending" },
          { id: 3, status: "completed", isScheduleOrphaned: true },
        ],
      },
    ]),
    { total: 2, completed: 1, pending: 1 }
  );
  const days = [
    { businessDate: "2026-07-20", sheets: [{ id: 1, roomName: "直播间 A" }] },
    {
      businessDate: "2026-07-21",
      sheets: [
        { id: 2, roomName: "直播间 B" },
        { id: 3, roomName: "直播间 A" },
      ],
    },
  ];
  assert.deepEqual(buildSheetWeekRoomTabs(days), [
    { roomName: "直播间 A", count: 2 },
    { roomName: "直播间 B", count: 1 },
  ]);
  assert.deepEqual(buildSheetWeekRoomTabs(days, "直播间 C"), [
    { roomName: "直播间 A", count: 2 },
    { roomName: "直播间 B", count: 1 },
    { roomName: "直播间 C", count: 0 },
  ]);
  assert.deepEqual(
    filterSheetWeekByRoom(days, "直播间 B").map((day) => day.sheets.map((sheet) => sheet.id)),
    [[], [2]]
  );
});
