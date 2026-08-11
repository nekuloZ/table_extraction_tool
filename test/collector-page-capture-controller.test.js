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

  assert.deepEqual(outcome, {
    failure: {
      status: "retrying",
      errorCode: "PAGE_CONTEXT_NOT_READY",
      errorMessage: "请打开 buyin 达人广场或达人详情页后再采集。",
    },
  });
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

  assert.deepEqual(outcome, {
    failure: {
      status: "retrying",
      errorCode: "SEARCH_PAGE_NOT_READY",
      errorMessage: "搜索区仍在加载",
    },
  });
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
