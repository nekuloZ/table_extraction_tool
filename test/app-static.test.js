const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");

const { createApp } = require("../src/app");

function buildApp() {
  return createApp({
    config: { trustProxy: false },
    healthCheck: async () => ({ database: "ok", r2: "ok" }),
  });
}

test("只公开页面和前端静态资源", async () => {
  const app = buildApp();

  await request(app).get("/").expect(200).expect("Content-Type", /html/);
  await request(app).get("/code.html").expect(200).expect("Content-Type", /html/);
  await request(app).get("/schedule").expect(200).expect("Content-Type", /html/);
  await request(app).get("/schedule.html").expect(200).expect("Content-Type", /html/);
  await request(app).get("/app.js").expect(200).expect("Content-Type", /javascript/);
  await request(app)
    .get("/schedule.js")
    .expect(200)
    .expect("Content-Type", /javascript/);
  await request(app)
    .get("/schedule-timeline.js")
    .expect(200)
    .expect("Content-Type", /javascript/);
  await request(app).get("/live-comparison/").expect(200).expect("Content-Type", /html/);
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
});
