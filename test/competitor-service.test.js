const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");

const {
  normalizeCompetitorPayload,
  parseDurationSeconds,
  parseInteger,
  parseLiveInfo,
} = require("../src/domain/competitor-metrics");
const {
  createCompetitorService,
} = require("../src/services/competitor-service");
const { createCompetitorsRouter } = require("../src/routes/competitors");
const { createApp } = require("../src/app");

function samplePayload() {
  return {
    keyword: "无线水泵厂商",
    opened: {
      uid: "uid-1",
      profileUrl: "https://buyin.example/profile?uid=uid-1",
      name: "同行A",
      summary: "2.65万粉丝 广东·深圳",
      avatar: "https://example.com/avatar.png",
    },
    overview: {
      cards: [{ title: "内容数据", num: "28", desc: "发布内容总数" }],
    },
    sceneTable: {
      headers: [
        "直播信息",
        "直播间曝光人数",
        "观看人数",
        "成交人数",
        "人数峰值",
        "平均在线人数",
        "带货商品",
      ],
      rows: [
        [
          "2026/07/04 16:04:18时长：7小时56分钟31秒",
          "23.37万",
          "6.97万暂无流量结构数据",
          "748",
          "1.2万",
          "538",
          "无线水泵",
        ],
      ],
    },
  };
}

function createMemoryRepository() {
  let nextRunId = 1;
  let nextSessionId = 1;
  const profiles = new Map();
  const sessions = new Map();
  const runs = [];

  return {
    async listProfiles() {
      return Array.from(profiles.values()).map((profile) => ({
        ...profile,
        session_count: Array.from(sessions.values()).filter(
          (session) => session.profile_uid === profile.uid
        ).length,
      }));
    },
    async listSessions() {
      return Array.from(sessions.values()).map((session) => ({
        ...session,
        profile_name: profiles.get(session.profile_uid)?.name || "",
      }));
    },
    async listRuns() {
      return runs;
    },
    async createRun(input) {
      const run = {
        id: nextRunId++,
        keyword: input.keyword,
        mode: input.mode,
        limit_count: input.limitCount,
        status: "pending",
        progress_current: 0,
        progress_total: 0,
        payload: input.payload,
        result_summary: {},
        created_at: new Date("2026-07-06T12:00:00.000Z"),
        updated_at: new Date("2026-07-06T12:00:00.000Z"),
      };
      runs.push(run);
      return run;
    },
    async claimNextRun({ executorId }) {
      const run = runs.find((entry) => entry.status === "pending");
      if (!run) return null;
      run.status = "running";
      run.executor_id = executorId;
      return run;
    },
    async updateRunProgress(id, input) {
      const run = runs.find((entry) => Number(entry.id) === Number(id));
      Object.assign(run, {
        status: input.status || run.status,
        progress_current: input.current ?? run.progress_current,
        progress_total: input.total ?? run.progress_total,
        error_message: input.message || run.error_message || "",
      });
      return run;
    },
    async completeRun(id, input) {
      const run = runs.find((entry) => Number(entry.id) === Number(id));
      run.status = "completed";
      run.result_summary = input.summary;
      return run;
    },
    async failRun(id, input) {
      const run = runs.find((entry) => Number(entry.id) === Number(id));
      run.status = input.status;
      run.error_message = input.message;
      return run;
    },
    async upsertProfile(profile) {
      const row = {
        uid: profile.uid,
        name: profile.name,
        avatar: profile.avatar,
        summary: profile.summary,
        profile_url: profile.profileUrl,
        source_keyword: profile.sourceKeyword,
        overview: profile.overview,
        raw_payload: profile.rawPayload,
        last_scraped_at: new Date("2026-07-06T12:00:00.000Z"),
        updated_at: new Date("2026-07-06T12:00:00.000Z"),
      };
      profiles.set(profile.uid, row);
      return row;
    },
    async upsertSessions(inputSessions) {
      return inputSessions.map((session) => {
        const key = `${session.profileUid}:${session.liveKey}`;
        const row = {
          id: sessions.get(key)?.id || nextSessionId++,
          profile_uid: session.profileUid,
          live_key: session.liveKey,
          live_started_at: session.liveStartedAt,
          duration_seconds: session.durationSeconds,
          exposed_viewers: session.exposedViewers,
          viewers: session.viewers,
          transaction_users: session.transactionUsers,
          viewer_peak: session.viewerPeak,
          average_online_users: session.averageOnlineUsers,
          products_text: session.productsText,
          raw_row: session.rawRow,
          scraped_at: new Date("2026-07-06T12:00:00.000Z"),
        };
        sessions.set(key, row);
        return row;
      });
    },
  };
}

test("同行字段清洗支持万单位和直播时长", () => {
  assert.equal(parseInteger("23.37万"), 233700);
  assert.equal(parseInteger("6.97万暂无流量结构数据"), 69700);
  assert.equal(parseDurationSeconds("时长：7小时56分钟31秒"), 28591);
  assert.deepEqual(parseLiveInfo("2026/07/04 16:04:18时长：7小时56分钟31秒"), {
    liveStartedAt: "2026-07-04T16:04:18+08:00",
    durationSeconds: 28591,
    text: "2026/07/04 16:04:18时长：7小时56分钟31秒",
  });
});

test("同行详情 payload 归一化为达人和场次", () => {
  const normalized = normalizeCompetitorPayload(samplePayload());
  assert.equal(normalized.profile.uid, "uid-1");
  assert.equal(normalized.sessions.length, 1);
  assert.equal(normalized.sessions[0].exposedViewers, 233700);
  assert.equal(normalized.sessions[0].viewers, 69700);
  assert.equal(normalized.sessions[0].transactionUsers, 748);
  assert.equal(normalized.sessions[0].viewerPeak, 12000);
  assert.equal(normalized.sessions[0].averageOnlineUsers, 538);
});

test("同行服务支持创建任务、领取任务和导入数据", async () => {
  const service = createCompetitorService({
    repository: createMemoryRepository(),
  });
  const run = await service.createRun({
    keyword: "无线水泵厂商",
    limit: 2,
    mode: "search_and_detail",
  });
  const claimed = await service.claimNextRun({ executorId: "local" });
  const imported = await service.importPayload(samplePayload());
  const profiles = await service.listProfiles();
  const sessions = await service.listSessions();

  assert.equal(run.status, "pending");
  assert.equal(claimed.status, "running");
  assert.equal(imported.summary.sessionCount, 1);
  assert.equal(profiles.length, 1);
  assert.equal(sessions.length, 1);
});

test("同行 API 暴露任务和导入入口", async () => {
  const service = createCompetitorService({
    repository: createMemoryRepository(),
  });
  const app = createApp({
    config: { trustProxy: false },
    competitorsRouter: createCompetitorsRouter({ service }),
  });

  const runResponse = await request(app)
    .post("/api/competitors/scrape-runs")
    .send({ keyword: "无线水泵厂商", limit: 1, mode: "search_and_detail" });
  const claimResponse = await request(app)
    .post("/api/competitors/scrape-runs/claim")
    .send({ executorId: "local" });
  const importResponse = await request(app)
    .post("/api/competitors/import")
    .send(samplePayload());
  const sessionResponse = await request(app).get("/api/competitors/sessions");

  assert.equal(runResponse.status, 201);
  assert.equal(claimResponse.status, 200);
  assert.equal(importResponse.status, 201);
  assert.equal(sessionResponse.body.data[0].profileName, "同行A");
});
