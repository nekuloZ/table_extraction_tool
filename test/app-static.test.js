const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");
const path = require("node:path");
const fs = require("node:fs");

const { createApp } = require("../src/app");

function buildApp() {
  return createApp({
    config: { trustProxy: false },
    healthCheck: async () => ({ database: "ok", r2: "ok" }),
  });
}

test("只公开页面和前端静态资源", async () => {
  const app = buildApp();
  const dashboardIndex = path.resolve(
    __dirname,
    "..",
    "frontend",
    "dashboard",
    "dist",
    "index.html"
  );
  const hasDashboard = fs.existsSync(dashboardIndex);

  await request(app).get("/").expect(200).expect("Content-Type", /html/);
  await request(app).get("/code.html").expect(200).expect("Content-Type", /html/);
  await request(app).get("/schedule").expect(200).expect("Content-Type", /html/);
  await request(app)
    .get("/schedule.html")
    .expect(200)
    .expect("Content-Type", /html/);
  await request(app).get("/streamers").expect(200).expect("Content-Type", /html/);
  await request(app)
    .get("/streamers/%E5%88%98%E6%B4%8B")
    .expect(200)
    .expect("Content-Type", /html/);
  await request(app).get("/live-data").expect(200).expect("Content-Type", /html/);
  await request(app).get("/qianchuan-data").expect(200).expect("Content-Type", /html/);
  await request(app).get("/qianchuan-materials").expect(200).expect("Content-Type", /html/);
  await request(app)
    .get("/qianchuan-materials/live-room")
    .expect(200)
    .expect("Content-Type", /html/);
  await request(app)
    .get("/qianchuan-materials/material")
    .expect(200)
    .expect("Content-Type", /html/);
  await request(app).get("/capture-executors").expect(404);
  await request(app).get("/capture-lab").expect(404);
  await request(app)
    .get("/live-comparison")
    .expect(200)
    .expect("Content-Type", /html/);
  await request(app)
    .get("/live-comparison/session/8")
    .expect(200)
    .expect("Content-Type", /html/);
  await request(app).get("/browser-sessions").expect(200).expect("Content-Type", /html/);
  await request(app).get("/browser-session-pair").expect(200).expect("Content-Type", /html/);
  if (hasDashboard) {
    const res = await request(app).get("/");
    assert.match(res.text, /<div id="root"><\/div>/);
  }
});

test("不通过静态目录公开服务端源码", async () => {
  const response = await request(buildApp()).get("/server.js");

  assert.equal(response.status, 404);
});

test("直播模块提供排班、主播和直播数据子路由", async () => {
  const app = createApp({ config: { trustProxy: false } });

  await request(app).get("/schedule").expect(200);
  await request(app).get("/streamers").expect(200);
  await request(app).get("/live-data").expect(200);
  await request(app).get("/qianchuan-data").expect(200);
  await request(app).get("/qianchuan-materials").expect(200);
  await request(app).get("/qianchuan-materials/live-room").expect(200);
  await request(app).get("/qianchuan-materials/material").expect(200);
  await request(app).get("/browser-sessions").expect(200);
  await request(app).get("/capture-executors").expect(404);
  await request(app).get("/capture-lab").expect(404);
});
