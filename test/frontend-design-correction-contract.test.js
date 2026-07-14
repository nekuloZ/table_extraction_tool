const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const dashboardDir = path.join(__dirname, "..", "frontend", "dashboard");

function readSource(...segments) {
  const filePath = path.join(dashboardDir, ...segments);
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
}

function importFresh(...segments) {
  const fileUrl = pathToFileURL(path.join(dashboardDir, ...segments));
  fileUrl.searchParams.set("contract", `${Date.now()}-${Math.random()}`);
  return import(fileUrl.href);
}

test("Tremor 交互色只使用 ed 语义 token，不保留默认亮蓝", () => {
  const tailwind = readSource("tailwind.config.js");
  const defaultBlue = /#(?:eff6ff|bfdbfe|60a5fa|3b82f6|1d4ed8)\b/i;

  assert.doesNotMatch(tailwind, defaultBlue);
  assert.match(tailwind, /brand:\s*\{[\s\S]*faint:\s*["']rgb\(var\(--ed-surface-soft\)/);
  assert.match(tailwind, /brand:\s*\{[\s\S]*muted:\s*["']rgb\(var\(--ed-border\)/);
  assert.match(tailwind, /brand:\s*\{[\s\S]*DEFAULT:\s*["']rgb\(var\(--ed-primary\)/);
  assert.match(tailwind, /ring:\s*\{[\s\S]*DEFAULT:\s*["']rgb\(var\(--ed-focus\)/);
});

test("demo API 和 fetch interceptor 共享确定性场景控制器", () => {
  const api = readSource("src", "demo", "api.js");
  const interceptor = readSource("src", "demo", "fetch-interceptor.js");
  const demoMain = readSource("src", "demo", "main.jsx");
  const productionMain = readSource("src", "main.jsx");
  const productionApi = readSource("src", "api.js");

  assert.match(api, /from ["']\.\/scenarioState["']/);
  assert.match(interceptor, /from ["']\.\/scenarioState["']/);
  assert.match(demoMain, /installDemoScenarioController/);
  assert.doesNotMatch(productionMain, /demo\/scenarioState|\.\/scenarioState/);
  assert.doesNotMatch(productionApi, /demo\/scenarioState|\.\/scenarioState/);
});

test("demo scenario 支持 URL 初始化、运行时切换和 stale refresh", async () => {
  const { createDemoScenarioController } = await importFresh(
    "src",
    "demo",
    "scenarioState.js"
  );
  const controller = createDemoScenarioController({
    search: "?demoTarget=competitors&demoState=first-error&demoDelay=75",
  });

  assert.deepEqual(controller.getState(), {
    target: "competitors",
    mode: "first-error",
    delay: 75,
  });
  assert.equal(
    controller.prepareRequest({
      method: "GET",
      path: "/api/competitors/profiles",
      delay: 250,
    }).shouldError,
    true
  );
  assert.equal(
    controller.prepareRequest({
      method: "GET",
      path: "/api/live-data-sheets",
      delay: 250,
    }).shouldError,
    false
  );

  controller.setScenario({ mode: "stale-refresh-error", delay: 10 });
  const first = controller.prepareRequest({
    method: "GET",
    path: "/api/competitors/sessions",
    delay: 250,
  });
  const refresh = controller.prepareRequest({
    method: "GET",
    path: "/api/competitors/sessions",
    delay: 250,
  });
  assert.equal(first.shouldError, false);
  assert.equal(refresh.shouldError, true);
  assert.equal(refresh.delay, 10);
});

test("mockDelay 可被 AbortSignal 取消且返回 AbortError", async () => {
  const { mockDelay } = await importFresh("src", "demo", "delay.js");
  const controller = new AbortController();
  const delayed = mockDelay(1_000, { signal: controller.signal });
  controller.abort();

  await assert.rejects(delayed, (error) => error?.name === "AbortError");
});
