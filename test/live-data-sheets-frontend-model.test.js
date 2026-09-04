const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const modelUrl = pathToFileURL(
  path.join(
    __dirname,
    "..",
    "frontend",
    "dashboard",
    "src",
    "live-data",
    "lib",
    "sheets.js"
  )
).href;

const sampleSheets = [
  {
    id: 1,
    accountId: 101,
    roomName: "吹风机直播间",
    hostName: "曾广钰",
    accountName: "大号",
    startMinute: 600,
    endMinute: 720,
    status: "completed",
  },
  {
    id: 2,
    accountId: 101,
    roomName: "水泵直播间",
    hostName: "卢家博",
    accountName: "大号",
    startMinute: 720,
    endMinute: 840,
    status: "needs_review",
  },
  {
    id: 3,
    accountId: 202,
    roomName: "水泵直播间",
    hostName: "刘洋",
    accountName: "小号",
    startMinute: 840,
    endMinute: 960,
    status: "not_started",
  },
  {
    id: 4,
    accountId: 202,
    roomName: "吹风机直播间",
    hostName: "小颖",
    accountName: "小号",
    startMinute: 960,
    endMinute: 1080,
    status: "pending",
  },
];

test("只有手动新增的续播数据单可以删除", async () => {
  const { canDeleteActualSegment } = await import(modelUrl);

  assert.equal(canDeleteActualSegment({ segmentNo: 1 }), false);
  assert.equal(canDeleteActualSegment({ segment_no: 1 }), false);
  assert.equal(canDeleteActualSegment({ segmentNo: 2 }), true);
});

test("直播数据单前端模型仅按可见数据单统计当天进度", async () => {
  const { buildDayProgress } = await import(modelUrl);

  const progress = buildDayProgress(sampleSheets);

  assert.equal(progress.total, 3);
  assert.equal(progress.processed, 1);
  assert.equal(progress.remaining, 2);
  assert.equal(progress.percent, 33);
  assert.equal(progress.headerText, "3 场排班 · 1 场已处理");
  assert.equal(progress.listText, "还有 2 条数据单需要处理");
  assert.equal(
    buildDayProgress([]).headerText,
    "按排班顺序补齐每一场直播数据。"
  );
});

test("直播数据单按 accountId 聚合账号直播链，并按账号筛选列表", async () => {
  const {
    accountKeyOf,
    buildLiveDataAccountTimelineRows,
    buildSheetListModel,
    filterSheetsForAccount,
  } = await import(modelUrl);

  assert.equal(accountKeyOf(sampleSheets[0]), "account:101");
  assert.deepEqual(
    buildLiveDataAccountTimelineRows(sampleSheets).map((row) => ({
      accountKey: row.accountKey,
      accountName: row.accountName,
      sheetIds: row.sheets.map((sheet) => sheet.id),
    })),
    [
      { accountKey: "account:101", accountName: "大号", sheetIds: [1, 2] },
      { accountKey: "account:202", accountName: "小号", sheetIds: [4] },
    ]
  );
  assert.deepEqual(
    filterSheetsForAccount(sampleSheets, "account:101").map((sheet) => sheet.id),
    [1, 2]
  );

  const model = buildSheetListModel(sampleSheets, {
    selectedAccountKey: "account:101",
    hostFilter: "卢家博",
    statusFilter: "needs_review",
  });

  assert.deepEqual(
    model.accounts.map((account) => [account.accountKey, account.count]),
    [["account:101", 2], ["account:202", 1]]
  );
  assert.deepEqual(model.hosts, ["曾广钰", "卢家博"]);
  assert.deepEqual(model.filteredSheets.map((sheet) => sheet.id), [2]);
});

test("缺少 accountId 的历史数据不会因同名账号跨直播间误合并", async () => {
  const { accountKeyOf, buildLiveDataAccountTimelineRows } = await import(modelUrl);
  const legacySheets = [
    { id: 11, accountName: "旧大号", roomId: 1, roomName: "A", startMinute: 600, endMinute: 660 },
    { id: 12, accountName: "旧大号", roomId: 2, roomName: "B", startMinute: 700, endMinute: 760 },
  ];

  assert.notEqual(accountKeyOf(legacySheets[0]), accountKeyOf(legacySheets[1]));
  assert.equal(buildLiveDataAccountTimelineRows(legacySheets).length, 2);
});

test("直播数据单默认保留账号选择，并优先处理未完成场次", async () => {
  const { chooseSelectedAccountKey, chooseSelectedSheetId } = await import(modelUrl);

  assert.equal(chooseSelectedAccountKey(sampleSheets, "account:202"), "account:202");
  assert.equal(chooseSelectedAccountKey(sampleSheets, "account:999"), "account:101");
  assert.equal(chooseSelectedAccountKey([], "account:101"), "");

  assert.equal(
    chooseSelectedSheetId(sampleSheets, 1, { preserveSelection: true, selectedAccountKey: "account:101" }),
    1
  );
  assert.equal(
    chooseSelectedSheetId(sampleSheets, 1, { preserveSelection: false, selectedAccountKey: "account:101" }),
    2
  );
  assert.equal(
    chooseSelectedSheetId(sampleSheets, 99, { preserveSelection: true, selectedAccountKey: "account:202" }),
    4
  );
  assert.equal(chooseSelectedSheetId([], 99), null);
});
