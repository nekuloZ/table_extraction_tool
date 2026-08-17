const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "demo"
);
const handlers = fs.readFileSync(path.join(root, "handlers.js"), "utf-8");
const browserFixtures = fs.readFileSync(
  path.join(root, "fixtures", "browserSessions.js"),
  "utf-8"
);
const liveFixtures = fs.readFileSync(
  path.join(root, "fixtures", "liveDataSheets.js"),
  "utf-8"
);
const qianchuanFixtures = fs.readFileSync(
  path.join(root, "fixtures", "qianchuanDataSheets.js"),
  "utf-8"
);

test("Demo 单场详情支持直接打开并演示版本化候选流", () => {
  assert.match(
    handlers,
    /findLiveDataSheet\(id\)\s*\|\|\s*getLiveDataSheets\(getToday\(\)\)/
  );
  assert.match(liveFixtures, /room === ROOMS\[0\] && i === 0/);
  assert.match(liveFixtures, /\? "needs_review"/);
  assert.match(qianchuanFixtures, /index === 0/);
  assert.match(handlers, /buildDemoReview/);
  assert.match(handlers, /ocr-previews/);
  assert.match(handlers, /ocr-inputs/);
  assert.match(handlers, /manual-inputs/);
  assert.match(handlers, /manual_calculated/);
  assert.match(handlers, /buildDemoIntegrity/);
  assert.doesNotMatch(handlers, /current-snapshot/);
  assert.match(liveFixtures, /metricValues/);
  assert.match(qianchuanFixtures, /metricValues/);
  assert.match(qianchuanFixtures, /qianchuanGmv/);
  assert.match(qianchuanFixtures, /\? "completed"/);
});

test("Demo 设备授权提供汇总、双表和状态操作所需接口", () => {
  assert.match(handlers, /from "\.\/fixtures\/browserSessions"/);
  assert.match(handlers, /pathname === "\/api\/browser-sessions\/devices"/);
  assert.match(handlers, /pathname === "\/api\/browser-sessions\/connections"/);
  assert.match(handlers, /\(authorize\|revoke\)/);
  assert.match(
    handlers,
    /const handlers = \[[\s\S]*handleBrowserSessions,[\s\S]*\];/
  );
  assert.equal(
    (browserFixtures.match(/id: "installation-/g) || []).length,
    5
  );
  assert.equal(
    (browserFixtures.match(/^  \["(?:compass|qianchuan|buyin)"/gm) || []).length,
    8
  );
  assert.match(browserFixtures, /leaseExpiresAt: relativeIso\(leaseOffset\)/);
});
