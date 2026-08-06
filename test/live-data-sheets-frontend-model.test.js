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
    roomName: "吹风机直播间",
    hostName: "曾广钰",
    accountName: "大号",
    startMinute: 600,
    status: "completed",
  },
  {
    id: 2,
    roomName: "吹风机直播间",
    hostName: "卢家博",
    accountName: "大号",
    startMinute: 720,
    status: "needs_review",
  },
  {
    id: 3,
    roomName: "水泵直播间",
    hostName: "刘洋",
    accountName: "小号",
    startMinute: 840,
    status: "not_started",
  },
  {
    id: 4,
    roomName: "吹风机直播间",
    hostName: "小颖",
    accountName: "小号",
    startMinute: 960,
    status: "pending",
  },
];

test("只有手动新增的续播数据单可以删除", async () => {
  const { canDeleteActualSegment } = await import(modelUrl);

  assert.equal(canDeleteActualSegment({ segmentNo: 1 }), false);
  assert.equal(canDeleteActualSegment({ segment_no: 1 }), false);
  assert.equal(canDeleteActualSegment({ segmentNo: 2 }), true);
});

test("直播数据单前端模型按完成和未开播统计当天进度", async () => {
  const { buildDayProgress } = await import(modelUrl);

  const progress = buildDayProgress(sampleSheets);

  assert.equal(progress.total, 4);
  assert.equal(progress.processed, 2);
  assert.equal(progress.remaining, 2);
  assert.equal(progress.percent, 50);
  assert.equal(progress.headerText, "4 场排班 · 2 场已处理");
  assert.equal(progress.listText, "还有 2 条数据单需要处理");
  assert.equal(
    buildDayProgress([]).headerText,
    "按排班顺序补齐每一场直播数据。"
  );
});

test("直播数据单前端模型生成房间 tab 和列表筛选结果", async () => {
  const { buildRoomTabs, buildSheetListModel } = await import(modelUrl);

  assert.deepEqual(buildRoomTabs(sampleSheets), [
    { roomName: "吹风机直播间", count: 3 },
    { roomName: "水泵直播间", count: 1 },
  ]);
  assert.deepEqual(buildRoomTabs([], "水泵直播间"), [
    { roomName: "水泵直播间", count: 0 },
  ]);

  const model = buildSheetListModel(sampleSheets, {
    selectedRoom: "吹风机直播间",
    hostFilter: "卢家博",
    statusFilter: "needs_review",
  });

  assert.deepEqual(model.hosts, ["曾广钰", "卢家博", "小颖"]);
  assert.deepEqual(
    model.filteredSheets.map((sheet) => sheet.id),
    [2]
  );
});

test("直播数据单前端模型选择默认房间和优先处理未完成场次", async () => {
  const { chooseSelectedRoom, chooseSelectedSheetId } = await import(modelUrl);

  assert.equal(chooseSelectedRoom(sampleSheets, "水泵直播间"), "水泵直播间");
  assert.equal(chooseSelectedRoom(sampleSheets, "不存在"), "不存在");
  assert.equal(chooseSelectedRoom([], "水泵直播间"), "水泵直播间");

  assert.equal(
    chooseSelectedSheetId(sampleSheets, 1, { preserveSelection: true }),
    1
  );
  assert.equal(
    chooseSelectedSheetId(sampleSheets, 1, { preserveSelection: false }),
    2
  );
  assert.equal(
    chooseSelectedSheetId(sampleSheets, 99, { preserveSelection: true }),
    2
  );
  assert.equal(chooseSelectedSheetId([], 99), null);
  assert.equal(
    chooseSelectedSheetId(sampleSheets, 1, {
      preserveSelection: true,
      selectedRoom: "水泵直播间",
    }),
    3
  );
});

test("直播数据单前端模型只把同直播间同账号且更早的场次作为接播候选", async () => {
  const { buildContinuationCandidates } = await import(modelUrl);

  const candidates = buildContinuationCandidates(sampleSheets, {
    id: 4,
    roomName: "吹风机直播间",
    accountName: "小号",
    startMinute: 960,
  });

  assert.deepEqual(
    candidates.map((sheet) => sheet.id),
    []
  );

  const accountMatchedCandidates = buildContinuationCandidates(sampleSheets, {
    id: 2,
    roomName: "吹风机直播间",
    accountName: "大号",
    startMinute: 720,
  });

  assert.deepEqual(
    accountMatchedCandidates.map((sheet) => sheet.id),
    [1]
  );
});
