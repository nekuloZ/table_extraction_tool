const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");

const {
  canonicalProfileUrl,
  normalizeCompetitorPayload,
  normalizeCompetitorSearchList,
  normalizeAvatar,
  normalizeProfileName,
  parseDurationSeconds,
  parseInteger,
  parseLiveInfo,
} = require("../src/domain/competitor-metrics");
const {
  createCompetitorService,
} = require("../src/services/competitor-service");
const {
  createCompetitorRepository,
} = require("../src/db/repositories/competitor-repository");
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

function sampleSearchListPayload() {
  return {
    keyword: "无线水泵厂商",
    items: [
      {
        uid: "uid-list-1",
        profileUrl: "https://buyin.example/profile?uid=uid-list-1",
        name: "同行列表A",
        summary: "2.21万",
        avatar: "https://example.com/list-a.png",
      },
    ],
  };
}

function repeatedBuyinSearchPayload() {
  return {
    keyword: "无线水泵厂商",
    items: [
      {
        uid: "temp-row-1",
        profileUrl:
          "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=real-daren-1&enter_from=1&scene=1&author_type=1",
        name: "同一个达人",
        summary: "2.21万",
        avatar: "https://example.com/same.png",
      },
    ],
  };
}

function duplicatedSearchListPayload(
  keyword = "无线水泵厂商",
  uidPrefix = "temp-duplicate"
) {
  return {
    keyword,
    items: [
      {
        uid: `${uidPrefix}-1`,
        profileUrl:
          `https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=${uidPrefix}-1&enter_from=1`,
        name: "无线水泵厂商",
        summary: "2.67万",
        avatar: "https://example.com/duplicate.png",
      },
      {
        uid: `${uidPrefix}-2`,
        profileUrl:
          `https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=${uidPrefix}-2&enter_from=1`,
        name: "无线水泵厂商",
        summary: "2.67万",
        avatar: "https://example.com/duplicate.png",
      },
    ],
  };
}

function repeatedBuyinDetailPayload() {
  return {
    ...samplePayload(),
    opened: {
      uid: "real-daren-1",
      profileUrl:
        "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=real-daren-1&enter_from=2",
      name: "同一个达人",
      summary: "2.21万",
      avatar: "https://example.com/same.png",
    },
  };
}

function createMemoryRepository() {
  let nextSessionId = 1;
  const profiles = new Map();
  const sessions = new Map();
  const mergeSourceKeywords = (...values) => {
    const seen = new Set();
    const items = [];
    values
      .flatMap((value) => String(value || "").split(/[、,，]/))
      .map((value) => value.trim())
      .filter(Boolean)
      .forEach((value) => {
        const key = value.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        items.push(value);
      });
    return items.join("、");
  };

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
        profile_url: profiles.get(session.profile_uid)?.profile_url || "",
      }));
    },
    async upsertProfile(profile) {
      const incomingDouyin = String(profile.douyinAccountId || "").trim();
      const noDouyinConflict = (item) =>
        !incomingDouyin ||
        !item.douyin_account_id ||
        item.douyin_account_id === incomingDouyin;
      const duplicate = Array.from(profiles.values()).find(
        (item) =>
          item.uid === profile.uid ||
          (incomingDouyin &&
            item.douyin_account_id &&
            item.douyin_account_id === incomingDouyin) ||
          (item.profile_url && item.profile_url === profile.profileUrl) ||
          (item.name &&
            profile.name &&
            item.name.toLowerCase() === profile.name.toLowerCase() &&
            item.summary &&
            profile.summary &&
            item.summary === profile.summary &&
            noDouyinConflict(item)) ||
          (item.name &&
            profile.name &&
            item.name.toLowerCase() === profile.name.toLowerCase() &&
            noDouyinConflict(item))
      );
      const uid = duplicate?.uid || profile.uid;
      const row = {
        uid,
        name: profile.name,
        avatar: profile.avatar,
        summary: profile.summary,
        profile_url: profile.profileUrl,
        douyin_account_id:
          profile.douyinAccountId || duplicate?.douyin_account_id || null,
        source_keyword: mergeSourceKeywords(
          duplicate?.source_keyword,
          profile.sourceKeyword
        ),
        manual_tags: duplicate?.manual_tags || [],
        account_note: duplicate?.account_note || "",
        overview: profile.overview,
        raw_payload: profile.rawPayload,
        last_scraped_at: new Date("2026-07-06T12:00:00.000Z"),
        updated_at: new Date("2026-07-06T12:00:00.000Z"),
      };
      profiles.set(uid, row);
      return row;
    },
    async updateProfileTags(uid, tags = []) {
      const profile = profiles.get(uid);
      if (!profile) return null;
      const row = {
        ...profile,
        manual_tags: tags,
        updated_at: new Date("2026-07-06T12:30:00.000Z"),
      };
      profiles.set(uid, row);
      return row;
    },
    async updateProfileNote(uid, note = "") {
      const profile = profiles.get(uid);
      if (!profile) return null;
      const row = {
        ...profile,
        account_note: note,
        updated_at: new Date("2026-07-06T12:30:00.000Z"),
      };
      profiles.set(uid, row);
      return row;
    },
    async deleteProfile(uid) {
      const existed = profiles.delete(uid);
      for (const [key, session] of sessions.entries()) {
        if (session.profile_uid === uid) sessions.delete(key);
      }
      return existed;
    },
    async clearAllData() {
      const profileCount = profiles.size;
      const sessionCount = sessions.size;
      profiles.clear();
      sessions.clear();
      return {
        profileCount,
        sessionCount,
        runCount: 0,
      };
    },
    async upsertSessions(inputSessions) {
      return inputSessions.map((session) => {
        // 对齐真实 repository：同一自然场次（profile_uid + 开播时间 + 时长）复用已有 live_key
        const natural = Array.from(sessions.values()).find(
          (item) =>
            item.profile_uid === session.profileUid &&
            item.live_started_at === session.liveStartedAt &&
            item.duration_seconds === session.durationSeconds
        );
        const liveKey = natural?.live_key || session.liveKey;
        const key = `${session.profileUid}:${liveKey}`;
        const row = {
          id: sessions.get(key)?.id || nextSessionId++,
          profile_uid: session.profileUid,
          live_key: liveKey,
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
  assert.equal(parseDurationSeconds("13h 1m"), 46860);
  assert.deepEqual(parseLiveInfo("2026/07/04 16:04:18时长：7小时56分钟31秒"), {
    liveStartedAt: "2026-07-04T16:04:18+08:00",
    durationSeconds: 28591,
    text: "2026/07/04 16:04:18时长：7小时56分钟31秒",
  });
  assert.deepEqual(parseLiveInfo("07/06 10:28 13h 1m"), {
    liveStartedAt: `${new Date().getFullYear()}-07-06T10:28:00+08:00`,
    durationSeconds: 46860,
    text: "07/06 10:28 13h 1m",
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
  assert.equal(normalizeProfileName("达人主页"), "");
  assert.equal(normalizeProfileName("达人昵称"), "");
  assert.equal(
    normalizeCompetitorPayload({
      ...samplePayload(),
      opened: { ...samplePayload().opened, name: "达人主页" },
    }).profile.name,
    ""
  );
  assert.equal(
    normalizeCompetitorPayload({
      ...samplePayload(),
      opened: { ...samplePayload().opened, name: "达人昵称" },
    }).profile.name,
    ""
  );
});

test("同行详情支持 buyin 场景分析短表头和粉丝数字段", () => {
  const normalized = normalizeCompetitorPayload({
    keyword: "gaosu1888",
    opened: {
      uid: "uid-short",
      profileUrl: "https://buyin.example/profile?uid=uid-short",
      name: "高速水泵工厂店",
      followerCount: "11.03万",
    },
    sceneTable: {
      headers: [
        "日期/场次",
        "时长",
        "曝光人数",
        "观看人数",
        "点击率",
        "成交人数",
        "观看成交率",
        "峰值在线",
        "平均在线",
      ],
      rows: [["07/06 10:28", "13h 1m", "90,500", "18,300", "20.22%", "30", "0.16%", "74", "25"]],
    },
  });

  assert.equal(normalized.profile.summary, "11.03万");
  assert.equal(normalized.sessions.length, 1);
  assert.equal(
    normalized.sessions[0].liveStartedAt,
    `${new Date().getFullYear()}-07-06T10:28:00+08:00`
  );
  assert.equal(normalized.sessions[0].durationSeconds, 46860);
  assert.equal(normalized.sessions[0].exposedViewers, 90500);
  assert.equal(normalized.sessions[0].viewers, 18300);
  assert.equal(normalized.sessions[0].transactionUsers, 30);
  assert.equal(normalized.sessions[0].viewerPeak, 74);
  assert.equal(normalized.sessions[0].averageOnlineUsers, 25);
});

test("同行头像优先保留 buyin 接口头像并过滤页面占位图", () => {
  assert.equal(
    normalizeAvatar(
      "data:image/svg+xml,%3Csvg viewBox='0 0 100 100' fill='none'%3E%3C/svg%3E"
    ),
    ""
  );
  const normalized = normalizeCompetitorSearchList({
    keyword: "无线水泵厂商",
    items: [
      {
        uid: "row-uid",
        name: "",
        avatar: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///w==",
        summary: "2.67万",
        author_base: {
          uid: "real-uid",
          nickname: "无线水泵厂商",
          avatar: "https://p9-sign.douyinpic.com/aweme/200x200/avatar.jpeg",
        },
      },
    ],
  });

  assert.equal(normalized.profiles[0].uid, "real-uid");
  assert.equal(normalized.profiles[0].name, "无线水泵厂商");
  assert.equal(
    normalized.profiles[0].avatar,
    "https://p9-sign.douyinpic.com/aweme/200x200/avatar.jpeg"
  );
});

test("同行达人身份优先使用规范化详情页 URL，重复采集不重复入库", async () => {
  assert.equal(
    canonicalProfileUrl(
      "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=real-daren-1&enter_from=1&scene=1"
    ),
    "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=real-daren-1"
  );

  const normalizedList = normalizeCompetitorSearchList(repeatedBuyinSearchPayload());
  const normalizedDetail = normalizeCompetitorPayload(repeatedBuyinDetailPayload());
  assert.equal(normalizedList.profiles[0].uid, "real-daren-1");
  assert.equal(normalizedDetail.profile.uid, "real-daren-1");

  const service = createCompetitorService({
    repository: createMemoryRepository(),
  });
  await service.importPayload(repeatedBuyinSearchPayload());
  await service.importPayload(repeatedBuyinSearchPayload());
  await service.importPayload(repeatedBuyinDetailPayload());
  await service.importPayload(repeatedBuyinDetailPayload());

  const profiles = await service.listProfiles();
  const sessions = await service.listSessions();
  assert.equal(profiles.length, 1);
  assert.equal(profiles[0].uid, "real-daren-1");
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].profileUid, "real-daren-1");
});

test("同行列表按昵称和粉丝数跨抖音号去重，避免临时 uid 造成重复入库", async () => {
  const normalized = normalizeCompetitorSearchList(duplicatedSearchListPayload());
  assert.equal(normalized.profiles.length, 1);
  assert.equal(normalized.summary.profileCount, 1);

  const service = createCompetitorService({
    repository: createMemoryRepository(),
  });
  await service.importPayload(duplicatedSearchListPayload("无线水泵厂商", "temp-a"));
  await service.importPayload(duplicatedSearchListPayload("潜水泵厂家", "temp-b"));

  const profiles = await service.listProfiles();
  assert.equal(profiles.length, 1);
  assert.equal(profiles[0].name, "无线水泵厂商");
  assert.equal(profiles[0].summary, "2.67万");
  assert.equal(profiles[0].sourceKeyword, "无线水泵厂商、潜水泵厂家");
});

test("同一抖音号轮换 uid 且粉丝数变化时档案不重复，场次按自然键合并", async () => {
  const buildPayload = (uid, summary) => ({
    keyword: "无线水泵工厂店",
    opened: {
      uid,
      profileUrl: `https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=${uid}`,
      name: "无线水泵工厂店",
      summary,
      douyinAccountId: "wuxianshuibeng",
      avatar: "https://example.com/wxsb.png",
    },
    overview: {},
    sceneTable: {
      headers: ["直播信息", "直播间曝光人数", "观看人数", "成交人数"],
      rows: [
        ["2026/07/23 10:28:40时长：13小时1分钟42秒", "29.85万", "3.02万", "70"],
      ],
    },
  });

  const service = createCompetitorService({
    repository: createMemoryRepository(),
  });
  // 模拟同一场次跨两天重复采集：uid 轮换、粉丝数（summary）每天变化
  await service.importPayload(buildPayload("rot-uid-day1", "11.59万"));
  await service.importPayload(buildPayload("rot-uid-day2", "11.81万"));

  const profiles = await service.listProfiles();
  const sessions = await service.listSessions();
  assert.equal(profiles.length, 1);
  assert.equal(profiles[0].douyinAccountId, "wuxianshuibeng");
  assert.equal(sessions.length, 1);
});

test("旧档案缺抖音号时按名称桥接合并，并补写抖音号", async () => {
  const service = createCompetitorService({
    repository: createMemoryRepository(),
  });
  // 旧数据：没有 douyinAccountId 的档案
  await service.importPayload({
    keyword: "安民水泵工厂",
    opened: {
      uid: "legacy-uid-1",
      profileUrl:
        "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=legacy-uid-1",
      name: "安民水泵工厂",
      summary: "1.09万",
      avatar: "https://example.com/am.png",
    },
    overview: {},
    sceneTable: { headers: [], rows: [] },
  });
  // 新版采集：uid 已轮换、粉丝数变化，但带来抖音号
  await service.importPayload({
    keyword: "安民水泵工厂",
    opened: {
      uid: "rot-uid-2",
      profileUrl:
        "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=rot-uid-2",
      name: "安民水泵工厂",
      summary: "1.11万",
      douyinAccountId: "anminshuibeng",
      avatar: "https://example.com/am.png",
    },
    overview: {},
    sceneTable: { headers: [], rows: [] },
  });

  const profiles = await service.listProfiles();
  assert.equal(profiles.length, 1);
  assert.equal(profiles[0].douyinAccountId, "anminshuibeng");
});

test("同名但抖音号不同的两个达人禁止合并（跨达人身份劫持防护）", async () => {
  const buildPayload = (uid, douyinAccountId) => ({
    keyword: "水泵工厂",
    opened: {
      uid,
      profileUrl: `https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=${uid}`,
      name: "水泵工厂",
      summary: "3.2万",
      douyinAccountId,
      avatar: "https://example.com/a.png",
    },
    overview: {},
    sceneTable: { headers: [], rows: [] },
  });

  const service = createCompetitorService({
    repository: createMemoryRepository(),
  });
  await service.importPayload(buildPayload("uid-a", "douyin-aaa"));
  await service.importPayload(buildPayload("uid-b", "douyin-bbb"));

  const profiles = await service.listProfiles();
  // 两个不同达人：必须各自独立建档，抖音号不得被改写
  assert.equal(profiles.length, 2);
  const douyinIds = profiles.map((item) => item.douyinAccountId).sort();
  assert.deepEqual(douyinIds, ["douyin-aaa", "douyin-bbb"]);

  // 无抖音号的同名新数据可以桥接到任一已有档案，但不得创建第三个
  await service.importPayload({
    keyword: "水泵工厂",
    opened: {
      uid: "uid-c",
      profileUrl: "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=uid-c",
      name: "水泵工厂",
      summary: "3.3万",
      avatar: "https://example.com/a.png",
    },
    overview: {},
    sceneTable: { headers: [], rows: [] },
  });
  const after = await service.listProfiles();
  assert.equal(after.length, 2);
});

test("同行达人商品标签由用户手动维护并去重保存", async () => {
  const service = createCompetitorService({
    repository: createMemoryRepository(),
  });
  await service.importPayload(sampleSearchListPayload());

  const result = await service.updateProfileTags("uid-list-1", {
    tags: [
      " 水泵 ",
      "水泵",
      "吹风机/高速泵",
      { label: "离心泵" },
      { tag: "增压泵" },
      { unexpected: "忽略" },
    ],
  });
  const profiles = await service.listProfiles();

  assert.deepEqual(result.manualTags, [
    "水泵",
    "吹风机",
    "高速泵",
    "离心泵",
    "增压泵",
  ]);
  assert.deepEqual(profiles[0].manualTags, [
    "水泵",
    "吹风机",
    "高速泵",
    "离心泵",
    "增压泵",
  ]);
});

test("同行账号备注持久化、可清空且不接受超长或非文本内容", async () => {
  const service = createCompetitorService({
    repository: createMemoryRepository(),
  });
  await service.importPayload(sampleSearchListPayload());

  const saved = await service.updateProfileNote("uid-list-1", {
    note: "  主推高速水泵\r\n晚间场重点观察  ",
  });
  const cleared = await service.updateProfileNote("uid-list-1", { note: "" });

  assert.equal(saved.note, "主推高速水泵\n晚间场重点观察");
  assert.equal(cleared.note, "");
  await assert.rejects(
    () => service.updateProfileNote("uid-list-1", { note: "x".repeat(501) }),
    /不能超过 500/
  );
  await assert.rejects(
    () => service.updateProfileNote("uid-list-1", { note: { text: "不是文本" } }),
    /必须是文本/
  );
});

test("同行服务支持列表导入、详情导入和删除达人", async () => {
  const service = createCompetitorService({
    repository: createMemoryRepository(),
  });
  const listImported = await service.importPayload(sampleSearchListPayload());
  const imported = await service.importPayload(samplePayload());
  const profiles = await service.listProfiles();
  const sessions = await service.listSessions();
  const deleted = await service.deleteProfile("uid-1");
  const remainingSessions = await service.listSessions();

  assert.equal(listImported.summary.profileCount, 1);
  assert.equal(imported.summary.sessionCount, 1);
  assert.equal(profiles.length, 2);
  assert.equal(sessions.length, 1);
  assert.deepEqual(deleted, { uid: "uid-1", deleted: true });
  assert.equal(remainingSessions.length, 0);
});

test("同行场景明细查询默认不截断，显式 limit 只作为保护上限", async () => {
  const queries = [];
  const repository = createCompetitorRepository({
    async query(text, values = []) {
      queries.push({ text, values });
      return { rows: [] };
    },
  });

  await repository.listSessions();
  await repository.listSessions({ limit: 6000 });

  assert.doesNotMatch(queries[0].text, /LIMIT \$/i);
  assert.match(queries[1].text, /LIMIT \$/i);
  assert.equal(queries[1].values.at(-1), 5000);
});

test("同行 API 暴露导入、查询和删除入口，不再暴露旧任务入口", async () => {
  const service = createCompetitorService({
    repository: createMemoryRepository(),
  });
  const app = createApp({
    config: { trustProxy: false },
    competitorsRouter: createCompetitorsRouter({ service }),
  });

  const importResponse = await request(app)
    .post("/api/competitors/import")
    .send(samplePayload());
  const sessionResponse = await request(app).get("/api/competitors/sessions");
  const profileResponse = await request(app).get("/api/competitors/profiles");
  const tagResponse = await request(app)
    .put("/api/competitors/profiles/uid-1/tags")
    .send({ tags: ["水泵", "水泵", { tag: "高速泵" }, {}] });
  const noteResponse = await request(app)
    .patch("/api/competitors/profiles/uid-1/note")
    .send({ note: "关注夜间转化" });
  const invalidNoteResponse = await request(app)
    .patch("/api/competitors/profiles/uid-1/note")
    .send({ note: { text: "不是文本" } });
  const missingNoteResponse = await request(app)
    .patch("/api/competitors/profiles/missing-profile/note")
    .send({ note: "关注夜间转化" });
  const deleteResponse = await request(app).delete("/api/competitors/profiles/uid-1");
  const clearResponse = await request(app).delete("/api/competitors");
  const afterClearProfiles = await request(app).get("/api/competitors/profiles");
  const afterClearSessions = await request(app).get("/api/competitors/sessions");
  const legacyTaskResponse = await request(app)
    .post("/api/competitors/scrape-runs")
    .send({ keyword: "无线水泵厂商", limit: 1, mode: "search_and_detail" });

  assert.equal(importResponse.status, 201);
  assert.equal(sessionResponse.body.data[0].profileName, "同行A");
  assert.equal(sessionResponse.body.data[0].profileUrl, samplePayload().opened.profileUrl);
  assert.equal(profileResponse.body.data[0].profileUrl, samplePayload().opened.profileUrl);
  assert.deepEqual(tagResponse.body.data.manualTags, ["水泵", "高速泵"]);
  assert.equal(noteResponse.status, 200);
  assert.equal(noteResponse.body.data.note, "关注夜间转化");
  assert.equal(invalidNoteResponse.status, 400);
  assert.match(invalidNoteResponse.body.error, /必须是文本/);
  assert.equal(missingNoteResponse.status, 404);
  assert.match(missingNoteResponse.body.error, /没有找到/);
  assert.equal(deleteResponse.status, 200);
  assert.equal(clearResponse.status, 200);
  assert.equal(clearResponse.body.data.cleared, true);
  assert.equal(afterClearProfiles.body.data.length, 0);
  assert.equal(afterClearSessions.body.data.length, 0);
  assert.equal(legacyTaskResponse.status, 404);
});
