const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const request = require("supertest");

const { createApp } = require("../src/app");
const { MIGRATIONS } = require("../src/db");
const {
  normalizeQianchuanPlanInput,
  normalizeQianchuanPlanUrl,
} = require("../src/domain/qianchuan-plan");
const {
  createQianchuanPlansRouter,
} = require("../src/routes/qianchuan-plans");
const {
  createQianchuanPlanService,
} = require("../src/services/qianchuan-plan-service");

function createMemoryRepository() {
  let nextId = 1;
  const rows = [];
  return {
    rows,
    async listPlans() {
      return [...rows].reverse();
    },
    async createPlan(input) {
      if (rows.some((row) => row.ad_id === input.adId)) {
        const error = new Error("duplicate");
        error.code = "23505";
        throw error;
      }
      const now = "2026-07-15T08:00:00.000Z";
      const row = {
        id: nextId++,
        plan_name: input.planName,
        room_name: input.roomName,
        account_name: input.accountName,
        qianchuan_account_name: input.qianchuanAccountName,
        ad_id: input.adId,
        canonical_url: input.canonicalUrl,
        created_at: now,
        updated_at: now,
      };
      rows.push(row);
      return row;
    },
    async updatePlan(id, input) {
      const index = rows.findIndex((row) => Number(row.id) === Number(id));
      if (index === -1) return null;
      const updated = {
        ...rows[index],
        plan_name: input.planName,
        room_name: input.roomName,
        account_name: input.accountName,
        qianchuan_account_name: input.qianchuanAccountName,
        ad_id: input.adId,
        canonical_url: input.canonicalUrl,
        updated_at: "2026-07-15T09:00:00.000Z",
      };
      rows[index] = updated;
      return updated;
    },

    async deletePlan(id) {
      const index = rows.findIndex((row) => Number(row.id) === Number(id));
      if (index === -1) return null;
      return rows.splice(index, 1)[0];
    },
  };
}

test("千川计划链接保留账户与计划 ID，去掉登录态和跟踪参数", () => {
  const normalized = normalizeQianchuanPlanUrl(
    "https://qianchuan.jinritemai.com/uni-prom/detail?aavid=1861262035223552&adId=1862258135453860&msToken=secret&a_bogus=trace"
  );

  assert.equal(normalized.advertiserId, "1861262035223552");
  assert.equal(normalized.adId, "1862258135453860");
  assert.equal(
    normalized.canonicalUrl,
    "https://qianchuan.jinritemai.com/uni-prom/detail?aavid=1861262035223552&adId=1862258135453860"
  );
  assert.doesNotMatch(normalized.canonicalUrl, /msToken|a_bogus|secret/);
});

test("千川计划输入要求计划、直播间、直播账号和官方详情页", () => {
  assert.throws(
    () => normalizeQianchuanPlanInput({ planName: "日常计划" }),
    /请填写千川计划链接/
  );
  assert.throws(
    () =>
      normalizeQianchuanPlanInput({
        planName: "日常计划",
        roomName: "水泵直播间",
        accountName: "小小号",
        planUrl: "https://example.com/uni-prom/detail?adId=1",
      }),
    /巨量千川计划详情页链接/
  );
  assert.throws(
    () =>
      normalizeQianchuanPlanInput({
        planName: "日常计划",
        roomName: "水泵直播间",
        accountName: "小小号",
        planUrl: "https://qianchuan.jinritemai.com/uni-prom/detail?adId=1",
      }),
    /缺少 aavid/
  );
});

test("千川计划 API 提供共享列表、添加、去重和移除登记", async () => {
  const repository = createMemoryRepository();
  const service = createQianchuanPlanService({ repository });
  const app = createApp({
    config: { trustProxy: false },
    qianchuanPlansRouter: createQianchuanPlansRouter({ service }),
  });
  const payload = {
    planName: "无线水泵日常投放",
    roomName: "水泵直播间",
    accountName: "小小号",
    qianchuanAccountName: "无线水泵工厂号",
    planUrl:
      "https://qianchuan.jinritemai.com/uni-prom/detail?aavid=1861262035223552&adId=1862258135453860&msToken=secret",
  };

  const created = await request(app)
    .post("/api/qianchuan-plans")
    .send(payload)
    .expect(201);
  assert.equal(created.body.data.accountName, "小小号");
  assert.equal(created.body.data.adId, "1862258135453860");
  assert.doesNotMatch(created.body.data.canonicalUrl, /msToken/);

  const listed = await request(app).get("/api/qianchuan-plans").expect(200);
  assert.equal(listed.body.data.length, 1);

  await request(app)
    .post("/api/qianchuan-plans")
    .send(payload)
    .expect(409)
    .expect(({ body }) => assert.match(body.error, /已经添加过/));

  const updated = await request(app)
    .patch(`/api/qianchuan-plans/${created.body.data.id}`)
    .send({ ...payload, qianchuanAccountName: "水泵1号" })
    .expect(200);
  assert.equal(updated.body.data.qianchuanAccountName, "水泵1号");
  assert.equal(
    updated.body.data.canonicalUrl,
    "https://qianchuan.jinritemai.com/uni-prom/detail?aavid=1861262035223552&adId=1862258135453860"
  );

  await request(app)
    .delete(`/api/qianchuan-plans/${created.body.data.id}`)
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.deleted, true));
  await request(app).delete("/api/qianchuan-plans/999").expect(404);
});

test("迁移和前端保留独立计划登记及素材数据入口", async () => {
  const sql = MIGRATIONS.join("\n");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS qianchuan_plans/i);
  assert.match(sql, /ad_id TEXT NOT NULL UNIQUE/i);
  assert.match(sql, /canonical_url TEXT NOT NULL/i);

  const root = path.resolve(__dirname, "..");
  const router = fs.readFileSync(
    path.join(root, "frontend/dashboard/src/router.jsx"),
    "utf8"
  );
  const sidebar = fs.readFileSync(
    path.join(root, "frontend/dashboard/src/components/Sidebar.jsx"),
    "utf8"
  );
  const planView = fs.readFileSync(
    path.join(root, "frontend/dashboard/src/views/QianchuanPlansView.jsx"),
    "utf8"
  );
  const materialView = fs.readFileSync(
    path.join(root, "frontend/dashboard/src/views/QianchuanMaterialsView.jsx"),
    "utf8"
  );

  assert.match(router, /path: "\/qianchuan-plans"/);
  assert.match(router, /path: "\/qianchuan-materials"/);
  assert.match(sidebar, /label: "巨量数据"/);
  assert.match(planView, /打开巨量千川/);
  assert.match(planView, /添加计划/);
  assert.match(planView, /target="_blank"/);
  assert.match(materialView, /<QianchuanModuleTabs \/>/);

  const app = createApp({ config: { trustProxy: false } });
  await request(app).get("/qianchuan-plans").expect(200).expect("Content-Type", /html/);
});
