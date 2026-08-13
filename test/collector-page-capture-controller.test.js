const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const CollectorPageCaptureController = require(path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture",
  "collector-page-capture-controller.js"
));

test("罗盘详情直接跳到 Buyin 达人主页时，不依赖旧详情接口回包", async () => {
  const compassUrl = "https://compass.jinritemai.com/shop/chance/rank-talent";
  const detailUrl = "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=v2_direct";
  const tabs = new Map([[1, { id: 1, windowId: 9, status: "complete", url: compassUrl }]]);
  let nextTabId = 3;
  const controller = CollectorPageCaptureController.create({
    attachDebugger: async () => {},
    compassIdentityMainBridgeFile: "compass-identity-main-bridge.js",
    chrome: {
      debugger: {
        onEvent: { addListener: () => {}, removeListener: () => {} },
      },
      scripting: { executeScript: async () => {} },
      tabs: {
        create: async ({ url, windowId }) => {
          const detailTab = { id: nextTabId++, windowId, status: "complete", url };
          tabs.set(detailTab.id, detailTab);
          return detailTab;
        },
        get: async (tabId) => tabs.get(tabId) || null,
        query: async ({ windowId } = {}) => Number.isInteger(windowId)
          ? [...tabs.values()].filter((item) => item.windowId === windowId)
          : [...tabs.values()],
        remove: async (tabId) => { tabs.delete(tabId); },
      },
    },
    collectorTaskPingMessage: "COLLECTOR_TASK_PING",
    detachDebugger: async () => {},
    sendDebuggerCommand: async () => ({}),
    sendTabMessage: async (tabId, message) => {
      if (message.type === "COLLECTOR_TASK_PING") return { ok: true };
      if (message.type === "COLLECTOR_TASK_OPEN_COMPASS_DETAIL") {
        tabs.set(2, { id: 2, openerTabId: tabId, windowId: 10, status: "loading", url: detailUrl });
        return { ok: true, data: { detail: { profile: { name: "华强北高速吹风机源头工厂" } } } };
      }
      if (message.type === "BUYIN_COMPETITOR_CAPTURE") {
        return {
          ok: true,
          data: {
            kind: "profile_detail",
            payload: {
              overview: { nickname: "华强北高速吹风机源头工厂" },
              sceneTable: { completeness: "complete", rows: [["2026-08-13"]], rowCount: 1 },
            },
          },
        };
      }
      throw new Error("unexpected message: " + message.type);
    },
    wait: () => new Promise((resolve) => setTimeout(resolve, 1)),
  });

  const outcome = await controller.captureCollectorTaskForTab(
    tabs.get(1),
    { id: 46328, triggerType: "manual", target: { name: "华强北高速吹风机源头工厂", targetKind: "enterprise" } },
    "compass"
  );

  assert.equal(outcome.resultSnapshot.snapshotState, "records");
  assert.equal(outcome.evidenceSnapshot.detailResolutionSource, "direct_navigation");
  assert.equal(outcome.evidenceSnapshot.detailPageUrl, detailUrl);
  assert.equal(tabs.get(1).url, compassUrl);
});

test("Buyin 尚未进入达人广场时，将定时采集放回队列重试", async () => {
  const controller = CollectorPageCaptureController.create({
    buyinIdentityMainBridgeFile: "buyin-identity-main-bridge.js",
    chrome: {
      scripting: { executeScript: async () => {} },
    },
    collectorTaskCaptureMessage: "COLLECTOR_TASK_CAPTURE",
    sendTabMessage: async () => ({
      ok: true,
      data: {
        capture: {
          kind: "unsupported",
          message: "请打开 buyin 达人广场或达人详情页后再采集。",
        },
      },
    }),
  });

  const outcome = await controller.captureBuyinCollectorTask(
    { id: 1 },
    { id: 32179, triggerType: "scheduled", target: { douyinAccountId: "28553792959" } }
  );

  assert.equal(outcome.failure.status, "retrying");
  assert.equal(outcome.failure.errorCode, "PAGE_CONTEXT_NOT_READY");
  assert.equal(outcome.failure.errorMessage, "请打开 buyin 达人广场或达人详情页后再采集。");
  assert.equal(outcome.failure.evidenceSnapshot.sourceType, "buyin");
});

test("Buyin 搜索区未稳定时，定时采集改为可退避重试", async () => {
  const controller = CollectorPageCaptureController.create({
    buyinIdentityMainBridgeFile: "buyin-identity-main-bridge.js",
    chrome: {
      scripting: { executeScript: async () => {} },
    },
    collectorTaskCaptureMessage: "COLLECTOR_TASK_CAPTURE",
    sendTabMessage: async () => ({
      ok: true,
      data: {
        capture: {
          kind: "search_not_ready",
          payload: { message: "搜索区仍在加载" },
        },
      },
    }),
  });

  const outcome = await controller.captureBuyinCollectorTask(
    { id: 1 },
    { id: 32179, triggerType: "scheduled", target: { douyinAccountId: "28553792959" } }
  );

  assert.equal(outcome.failure.status, "retrying");
  assert.equal(outcome.failure.errorCode, "SEARCH_PAGE_NOT_READY");
  assert.equal(outcome.failure.errorMessage, "搜索区仍在加载");
  assert.equal(outcome.failure.evidenceSnapshot.searches.primary.kind, "search_not_ready");
});

test("Buyin 搜索在等待期仍为空时，定时采集保留证据并退避重试", async () => {
  const controller = CollectorPageCaptureController.create({
    buyinIdentityMainBridgeFile: "buyin-identity-main-bridge.js",
    chrome: { scripting: { executeScript: async () => {} } },
    collectorTaskCaptureMessage: "COLLECTOR_TASK_CAPTURE",
    sendTabMessage: async () => ({
      ok: true,
      data: {
        pageUrl: "https://buyin.jinritemai.com/dashboard/servicehall/daren-square",
        pageTitle: "达人广场",
        capturedAt: "2026-08-11T05:10:00.000Z",
        capture: {
          kind: "creator_not_found",
          payload: {
            retryableSearchEmpty: true,
            message: "搜索结果为空",
            diagnostic: {
              primarySearch: {
                kind: "search_empty",
                keyword: "61488535860",
                search: { searched: true, clicked: true, changed: true, settled: true, empty: true, timedOut: true, waitedMs: 12000 },
                candidates: [],
              },
            },
          },
        },
      },
    }),
  });

  const outcome = await controller.captureBuyinCollectorTask(
    { id: 1 },
    { id: 32182, triggerType: "scheduled", target: { douyinAccountId: "61488535860", targetKind: "creator" } }
  );

  assert.equal(outcome.failure.status, "retrying");
  assert.equal(outcome.failure.errorCode, "SEARCH_RESULT_EMPTY_UNCONFIRMED");
  assert.equal(outcome.failure.evidenceSnapshot.searches.primary.empty, true);
  assert.equal(outcome.failure.evidenceSnapshot.searches.primary.waitedMs, 12000);
  assert.equal(outcome.failure.evidenceSnapshot.searchPage.title, "达人广场");
});

test("手动补抓没有重试窗口，页面未就绪时仍保留明确失败", async () => {
  const controller = CollectorPageCaptureController.create({
    buyinIdentityMainBridgeFile: "buyin-identity-main-bridge.js",
    chrome: {
      scripting: { executeScript: async () => {} },
    },
    collectorTaskCaptureMessage: "COLLECTOR_TASK_CAPTURE",
    sendTabMessage: async () => ({
      ok: true,
      data: {
        capture: {
          kind: "unsupported",
          message: "请打开 buyin 达人广场或达人详情页后再采集。",
        },
      },
    }),
  });

  const outcome = await controller.captureBuyinCollectorTask(
    { id: 1 },
    { id: 32180, triggerType: "manual", target: { douyinAccountId: "28553792959" } }
  );

  assert.equal(outcome.failure.status, "failed");
  assert.equal(outcome.failure.errorCode, "PAGE_CONTEXT_NOT_READY");
});

test("达人历史分页不完整时，定时任务明确重试而不把部分数据回传成功", async () => {
  const controller = CollectorPageCaptureController.create({
    buyinIdentityMainBridgeFile: "buyin-identity-main-bridge.js",
    chrome: {
      scripting: { executeScript: async () => {} },
      tabs: { update: async () => ({ id: 2 }) },
    },
    collectorTaskCaptureMessage: "COLLECTOR_TASK_CAPTURE",
    collectorTaskPingMessage: "COLLECTOR_TASK_PING",
    sendTabMessage: async (_tabId, message) => {
      if (message.type === "COLLECTOR_TASK_PING") return { ok: true };
      if (message.payload?.profile) {
        return {
          ok: true,
          data: {
            capture: {
              kind: "profile_detail",
              payload: {
                sceneTable: {
                  headers: ["日期"],
                  rows: [["2026-08-05"]],
                  rowCount: 1,
                  completeness: "incomplete",
                  completenessReason: "page_limit",
                },
              },
            },
          },
        };
      }
      return {
        ok: true,
        data: {
          capture: {
            kind: "search_list",
            payload: { selectedItem: { profileUrl: "https://buyin.example/daren-profile?uid=1" } },
          },
        },
      };
    },
    waitForTabComplete: async () => ({ id: 2 }),
  });

  const outcome = await controller.captureBuyinCollectorTask(
    { id: 1 },
    { id: 32181, triggerType: "scheduled", target: { douyinAccountId: "28553792959", targetKind: "creator" } }
  );

  assert.deepEqual(outcome, {
    failure: {
      status: "retrying",
      errorCode: "HISTORY_PAGINATION_INCOMPLETE",
      errorMessage: "达人直播历史分页未完整采集（page_limit），未将部分数据标记为成功。",
    },
  });
});
