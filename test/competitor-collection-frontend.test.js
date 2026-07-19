const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const root = path.join(__dirname, "..");
const viewFile = path.join(root, "frontend", "dashboard", "src", "views", "CompetitorsView.jsx");
const managementFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "competitors",
  "collection",
  "CompetitorCollectionManagement.jsx"
);
const modelFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "competitors",
  "collection",
  "collectionModel.js"
);

test("同行页面保留分析入口，并提供独立的采集管理入口", () => {
  const view = fs.readFileSync(viewFile, "utf-8");

  assert.match(view, /CompetitorCollectionManagement/);
  assert.match(view, /activeTab/);
  assert.match(view, /同行分析/);
  assert.match(view, /采集管理/);
  assert.match(view, /activeTab === "collection"/);
  assert.match(view, /taskDrawerOpen && activeTab === "analysis"/);
});

test("采集管理覆盖目标、访问账号、终端状态和可审计的手动补抓", () => {
  const source = fs.readFileSync(managementFile, "utf-8");

  for (const endpoint of [
    "/api/competitors/collection/access-accounts",
    "/api/competitors/collection/targets",
    "/api/competitors/collection/runs?limit=50",
    "/api/browser-sessions/connections",
    "/api/browser-sessions/devices",
  ]) {
    assert.match(source, new RegExp(endpoint.replace(/[/?]/g, "\\$&")));
  }
  for (const label of [
    "同行目标",
    "访问账号",
    "终端与固定来源",
    "任务历史",
    "新增同行",
    "手动补抓",
    "每日 07:00",
  ]) {
    assert.match(source, new RegExp(label));
  }
  assert.match(source, /Promise\.allSettled/);
  assert.match(source, /window\.confirm/);
  assert.match(source, /StatusPill/);
  assert.match(source, /Enterprise|enterprise/);
});

test("目标草稿强制企业号单主品类和独立固定来源", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const accounts = [{ id: 7, name: "抖店 A", status: "active", categories: ["智能家居", "汽车用品"] }];
  const connections = [
    {
      sourceType: "buyin",
      roomName: "同行查询",
      accountName: "抖店 A",
      ownerDeviceId: "device-a",
      containerId: "container-buyin",
      bindingStatus: "active",
    },
    {
      sourceType: "compass",
      roomName: "同行查询",
      accountName: "抖店 A",
      ownerDeviceId: "device-a",
      containerId: "container-compass",
      bindingStatus: "active",
    },
  ];
  assert.deepEqual(
    model.filterCollectionConnections([
      ...connections,
      { sourceType: "qianchuan", containerId: "container-buyin", ownerDeviceId: "device-a" },
    ]).map((item) => item.sourceType),
    ["compass"]
  );

  const creatorConnection = model.connectionKey(connections[0]);
  const creator = model.validateCollectionTargetDraft(
    {
      douyinAccountId: "creator-1",
      targetKind: "creator",
      accessAccountId: "7",
      connectionKey: creatorConnection,
    },
    accounts,
    connections
  );
  assert.equal(creator.sourceType, "buyin");
  assert.equal(creator.primaryCategory, "");
  assert.equal(creator.containerId, "container-buyin");

  assert.throws(
    () => model.validateCollectionTargetDraft(
      {
        douyinAccountId: "enterprise-1",
        targetKind: "enterprise",
        primaryCategory: "3C数码",
        accessAccountId: "7",
        connectionKey: model.connectionKey(connections[1]),
      },
      accounts,
      connections
    ),
    /主品类/
  );

  const enterprise = model.validateCollectionTargetDraft(
    {
      douyinAccountId: "enterprise-1",
      targetKind: "enterprise",
      primaryCategory: "智能家居",
      accessAccountId: "7",
      connectionKey: model.connectionKey(connections[1]),
    },
    accounts,
    connections
  );
  assert.equal(enterprise.sourceType, "compass");
  assert.equal(enterprise.primaryCategory, "智能家居");
  assert.equal(enterprise.deviceId, "device-a");
});

test("今日 07:00 汇总只统计上海业务日的定时任务", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const now = new Date("2026-07-19T00:30:00.000Z");
  assert.equal(model.shanghaiBusinessDate(now), "2026-07-19");
  const summary = model.buildCollectionSummary({
    now,
    targets: [{ id: 1 }, { id: 2 }],
    runs: [
      { id: 1, triggerType: "scheduled", businessDate: "2026-07-19", status: "succeeded" },
      { id: 2, triggerType: "scheduled", businessDate: "2026-07-19", status: "login_required" },
      { id: 3, triggerType: "manual", businessDate: "2026-07-19", status: "succeeded" },
      { id: 4, triggerType: "scheduled", businessDate: "2026-07-18", status: "failed" },
    ],
  });
  assert.equal(summary.scheduledDone, 1);
  assert.equal(summary.needsAttention, 1);
  assert.equal(summary.todayRuns.length, 2);
});
