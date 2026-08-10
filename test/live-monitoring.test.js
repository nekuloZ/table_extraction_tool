const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const request = require("supertest");

const { createApp } = require("../src/app");
const {
  buildLiveMonitorStatus,
  issueFor,
} = require("../src/domain/live-monitoring");
const {
  createCaptureLabRepository,
} = require("../src/db/repositories/capture-lab-repository");
const { createLiveMonitorRouter } = require("../src/routes/live-monitor");
const { createLiveMonitorService } = require("../src/services/live-monitor-service");

function at(base, minutes) {
  return new Date(new Date(base).getTime() + minutes * 60 * 1000).toISOString();
}

function createRun({ id, startedAt, phaseIndex, online, viewers, spend, gmv }) {
  return {
    id,
    status: "succeeded",
    raw_payload: {
      snapshot: {
        source: "qianchuan_dashboard",
        capturedAt: at(startedAt, phaseIndex * 10 + 1),
        expectedCaptureIntervalSeconds: 60,
        session: {
          roomName: "一号直播间",
          accountName: "千川主账号",
          liveStartTime: startedAt,
        },
        context: { liveRoomId: `room-${startedAt}` },
        metrics: {
          qianchuanOnlineViewers: { value: online },
          qianchuanViewers: { value: viewers },
          qianchuanSpend: { value: spend },
          qianchuanGmv: { value: gmv },
        },
      },
    },
  };
}

function sessionRuns({ idStart, startedAt, phaseValues }) {
  return phaseValues.map((metrics, index) =>
    createRun({ id: idStart + index, startedAt, phaseIndex: index, ...metrics })
  );
}

function historicalRuns() {
  return Array.from({ length: 8 }, (_, index) => {
    const startedAt = at("2026-07-01T00:00:00.000Z", index * 3 * 60);
    return sessionRuns({
      idStart: index * 10 + 1,
      startedAt,
      phaseValues: [
        { online: 100, viewers: 1000, spend: 0, gmv: 0 },
        { online: 100, viewers: 1020, spend: 100, gmv: 300 },
        { online: 100, viewers: 1040, spend: 200, gmv: 600 },
      ],
    });
  }).flat();
}

function currentSession(phaseValues) {
  return sessionRuns({
    idStart: 999,
    startedAt: "2026-07-02T06:00:00.000Z",
    phaseValues,
  });
}

function monitorFor(currentValues, { now } = {}) {
  const runs = [...historicalRuns(), ...currentSession(currentValues)];
  const capturedAt = runs.at(-1).raw_payload.snapshot.capturedAt;
  return buildLiveMonitorStatus(runs, {
    now: now || new Date(new Date(capturedAt).getTime() + 60 * 1000),
  });
}

test("P1：高消耗且 ROI 或 GMV 任一变差即可形成效率信号", () => {
  const baseline = {
    spendDelta: { p75: 100 },
    roi: { p25: 2 },
    gmvDelta: { p25: 300 },
  };
  assert.equal(
    issueFor({ spendDelta: 120, roi: 1.5, gmvDelta: 500 }, baseline).efficiency,
    true
  );
  assert.equal(
    issueFor({ spendDelta: 120, roi: 3, gmvDelta: 200 }, baseline).efficiency,
    true
  );
  assert.equal(
    issueFor({ spendDelta: 100, roi: 1.5, gmvDelta: 200 }, baseline).efficiency,
    false
  );
});

test("P1：同一流量信号相邻两窗成立才形成黄标", () => {
  const status = monitorFor([
    { online: 100, viewers: 1000, spend: 0, gmv: 0 },
    { online: 50, viewers: 1005, spend: 100, gmv: 300 },
    { online: 50, viewers: 1010, spend: 200, gmv: 600 },
  ]);
  const session = status.currentSession;
  assert.equal(session.isActive, true);
  assert.equal(session.current.traffic, true);
  assert.equal(session.current.efficiency, false);
  assert.equal(session.current.continuity.traffic, true);
  assert.equal(session.severity, "warning");
});

test("P1：上一窗流量、下一窗效率不可跨类型形成黄标", () => {
  const status = monitorFor([
    { online: 100, viewers: 1000, spend: 0, gmv: 0 },
    { online: 50, viewers: 1005, spend: 100, gmv: 300 },
    { online: 100, viewers: 1026, spend: 350, gmv: 400 },
  ]);
  const session = status.currentSession;
  assert.equal(session.timeline[1].traffic, true);
  assert.equal(session.timeline[2].efficiency, true);
  assert.equal(session.current.continuity.traffic, false);
  assert.equal(session.current.continuity.efficiency, false);
  assert.equal(session.severity, "normal");
});

test("P1：流量和效率都在同一对窗口连续成立才形成红标", () => {
  const status = monitorFor([
    { online: 100, viewers: 1000, spend: 0, gmv: 0 },
    { online: 50, viewers: 1005, spend: 350, gmv: 100 },
    { online: 50, viewers: 1010, spend: 700, gmv: 200 },
  ]);
  const session = status.currentSession;
  assert.equal(session.current.continuity.traffic, true);
  assert.equal(session.current.continuity.efficiency, true);
  assert.equal(session.severity, "critical");
});

test("P1：单指标基线够样本时可独立判定，150 秒内仍新鲜且过期不新增异常", () => {
  const partialHistory = historicalRuns().map((run) => ({
    ...run,
    raw_payload: {
      ...run.raw_payload,
      snapshot: {
        ...run.raw_payload.snapshot,
        metrics: {
          ...run.raw_payload.snapshot.metrics,
          qianchuanSpend: { value: null },
          qianchuanGmv: { value: null },
        },
      },
    },
  }));
  const partialStatus = buildLiveMonitorStatus(
    [
      ...partialHistory,
      ...currentSession([
        { online: 100, viewers: 1000, spend: null, gmv: null },
        { online: 50, viewers: 1005, spend: null, gmv: null },
        { online: 50, viewers: 1010, spend: null, gmv: null },
      ]),
    ],
    { now: new Date("2026-07-02T06:21:30.000Z") }
  );
  assert.equal(partialStatus.currentSession.current.traffic, true);
  assert.equal(partialStatus.currentSession.current.baseline.online !== null, true);
  assert.equal(partialStatus.currentSession.current.baseline.roi, null);
  assert.equal(partialStatus.currentSession.baselineReady, true);
  assert.equal(partialStatus.currentSession.baselineBuildingMetrics.includes("roi"), true);

  const runs = [...historicalRuns(), ...currentSession([
    { online: 100, viewers: 1000, spend: 0, gmv: 0 },
    { online: 50, viewers: 1005, spend: 100, gmv: 300 },
    { online: 50, viewers: 1010, spend: 200, gmv: 600 },
  ])];
  const lastCapturedAt = runs.at(-1).raw_payload.snapshot.capturedAt;
  const freshStatus = buildLiveMonitorStatus(runs, {
    now: new Date(new Date(lastCapturedAt).getTime() + 150 * 1000),
  });
  assert.equal(freshStatus.currentSession.isActive, true);
  const status = buildLiveMonitorStatus(runs, {
    now: new Date(new Date(lastCapturedAt).getTime() + 151 * 1000),
  });
  assert.equal(status.currentSession.isActive, false);
  assert.equal(status.currentSession.freshness.maximumAgeSeconds, 150);
  assert.equal(status.currentSession.severity, "normal");
});

test("P1：受限 repository 只查询指定直播间与账号的当前场次加 12 场历史", async () => {
  let call;
  const repository = createCaptureLabRepository({
    async query(sql, params) {
      call = { sql, params };
      return { rows: [] };
    },
  });
  await repository.listMonitorRuns({
    roomName: "一号直播间",
    accountName: "千川主账号",
    maxSessions: 99,
  });
  assert.deepEqual(call.params, ["一号直播间", "千川主账号", 13]);
  assert.match(call.sql, /raw_payload #>> '\{snapshot,session,roomName\}' = \$1/);
  assert.match(call.sql, /raw_payload #>> '\{snapshot,session,accountName\}' = \$2/);
  assert.match(call.sql, /LIMIT \$3/);
  assert.doesNotMatch(call.sql, /LIMIT 5000/);
});

test("P1：已挂载 API 需要直播间身份，并转交受限查询服务", async () => {
  let received;
  const service = createLiveMonitorService({
    captureLabRepository: {
      async listMonitorRuns(input) {
        received = input;
        return [];
      },
    },
    now: () => new Date("2026-07-02T07:00:00.000Z"),
  });
  const app = createApp({
    config: { trustProxy: false },
    liveMonitorRouter: createLiveMonitorRouter({ service }),
  });
  await request(app).get("/api/live-monitor/status").expect(400);
  const response = await request(app)
    .get("/api/live-monitor/status?roomName=%E4%B8%80%E5%8F%B7%E7%9B%B4%E6%92%AD%E9%97%B4&accountName=%E5%8D%83%E5%B7%9D%E4%B8%BB%E8%B4%A6%E5%8F%B7")
    .expect(200);

  assert.deepEqual(received, {
    roomName: "一号直播间",
    accountName: "千川主账号",
    maxSessions: 13,
  });
  assert.deepEqual(response.body.data.scope, {
    roomName: "一号直播间",
    accountName: "千川主账号",
  });
});

test("P1：服务端入口和直播工作台状态带均已接入", () => {
  const root = path.join(__dirname, "..");
  const server = fs.readFileSync(path.join(root, "server.js"), "utf8");
  const app = fs.readFileSync(path.join(root, "src", "app.js"), "utf8");
  const bridge = [
    fs.readFileSync(path.join(root, "extensions", "qianchuan-material-capture", "background.js"), "utf8"),
    fs.readFileSync(
      path.join(root, "extensions", "qianchuan-material-capture", "live-dashboard-bridge-controller.js"),
      "utf8"
    ),
  ].join("\n");
  const view = fs.readFileSync(
    path.join(root, "frontend", "dashboard", "src", "views", "LiveDataView.jsx"),
    "utf8"
  );
  const band = fs.readFileSync(
    path.join(root, "frontend", "dashboard", "src", "live-data", "components", "LiveMonitorBand.jsx"),
    "utf8"
  );

  assert.match(server, /createLiveMonitorService/);
  assert.match(server, /liveMonitorRouter/);
  assert.match(app, /\/api\/live-monitor/);
  assert.match(view, /LiveMonitorBand/);
  assert.match(view, /enabled=\{selectedDate === shanghaiDate\(\)\}/);
  assert.match(band, /\/api\/live-monitor\/status/);
  assert.match(band, /异常时间线/);
  assert.match(band, /数据已过期/);
  assert.match(band, /中位/);
  assert.match(bridge, /expectedCaptureIntervalSeconds/);
  assert.match(bridge, /roomName: boundExecutor\.roomName/);
  assert.match(bridge, /accountName: boundExecutor\.accountName/);
});
