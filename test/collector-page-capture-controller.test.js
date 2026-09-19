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

function compassProbeAction(expression) {
  if (expression.includes('if ("clear" === "clear")')) return "clear";
  if (expression.includes('if ("read" === "read")')) return "read";
  return "arm";
}

function compassClickTarget() {
  return {
    clientX: 320,
    clientY: 240,
    rowFingerprint: { rowIndex: 0, accountName: "华强北高速吹风机源头工厂" },
  };
}

for (const [finalConfirmation, sameTab, redirectUid] of [[false, false], [true, false], [true, true], [true, false, true]]) test(`罗盘详情直达主页，finalConfirmation=${finalConfirmation},sameTab=${sameTab},redirectUid=${Boolean(redirectUid)}`, async () => {
  const compassUrl = "https://compass.jinritemai.com/shop/chance/rank-talent";
  const detailUrl = "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=v2_direct";
  const tabs = new Map([[1, { id: 1, windowId: 9, status: "complete", url: compassUrl }]]);
  const debuggerCommands = [];
  const probeActions = [];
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
          : [...tabs.values()].map(item => redirectUid && item.id === 2
            ? { ...item, url: detailUrl.replace("v2_direct", "entry_uid") } : item),
        remove: async (tabId) => { tabs.delete(tabId); },
      },
    },
    collectorTaskPingMessage: "COLLECTOR_TASK_PING",
    detachDebugger: async () => {},
    sendDebuggerCommand: async (tabId, method, params) => {
      debuggerCommands.push({ method, params });
      if (method === "Runtime.evaluate") {
        const action = compassProbeAction(params.expression);
        probeActions.push(action);
        return {
          result: {
            value: action === "arm"
              ? { phase: "armed", targetMatched: true, trusted: false, eventTypes: [], rowIndex: 0, contextLost: false }
              : { phase: "delivered", targetMatched: true, trusted: true, eventTypes: ["pointerdown", "mousedown", "mouseup", "click"], rowIndex: 0, contextLost: false },
          },
        };
      }
      if (method === "Input.dispatchMouseEvent" && params.type === "mouseReleased") {
        const openedId = sameTab ? tabId : 2;
        tabs.set(openedId, { id: openedId, openerTabId: sameTab ? undefined : tabId, windowId: 10, status: "complete", url: detailUrl });
      }
      return {};
    },
    sendTabMessage: async (tabId, message) => {
      if (message.type === "COLLECTOR_TASK_PING") return { ok: true };
      if (message.type === "COLLECTOR_TASK_OPEN_COMPASS_DETAIL") {
        return {
          ok: true,
          data: {
            detail: { profile: { name: "华强北高速吹风机源头工厂" }, rankRecord: { canonicalPlatformUid: "author-1" } },
            clickTarget: compassClickTarget(),
          },
        };
      }
      if (message.type === "BUYIN_COMPETITOR_CAPTURE") {
        assert.equal(finalConfirmation, false, "final confirmation must not capture live history");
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
      if (message.type === "BUYIN_PROFILE_METADATA_READ") {
        assert.equal(message.payload.expectedPageUid, "v2_direct");
        return { ok: true, data: { pageUid: "v2_direct", profileUrl: detailUrl, name: "最终主页名称", avatar: "" } };
      }
      throw new Error("unexpected message: " + message.type);
    },
    wait: () => new Promise((resolve) => setTimeout(resolve, 1)),
  });

  if (finalConfirmation) {
    const result = await controller.confirmProfileForLookup(tabs.get(1), {
      purpose: "profile_confirmation", accountName: "华强北高速吹风机源头工厂",
      expectedIdentity: { targetKind: "enterprise", canonicalPlatformUid: "author-1" },
    }, "compass");
    assert.deepEqual(result, { pageUid: "v2_direct", profileUrl: detailUrl, name: "最终主页名称",
      avatar: "", targetKind: "enterprise", canonicalPlatformUid: "author-1", douyinAccountId: "" });
    assert.equal(nextTabId, 3, "confirmation must reuse the associated page, not open a second one");
    assert.equal(tabs.has(sameTab ? 1 : 2), true, "reused page must remain open");
    assert.equal(tabs.has(1), true, "original session page preserved");
    return;
  }
  const outcome = await controller.captureCollectorTaskForTab(
    tabs.get(1),
    { id: 46328, triggerType: "manual", target: { name: "华强北高速吹风机源头工厂", targetKind: "enterprise" } },
    "compass"
  );

  assert.equal(outcome.resultSnapshot.snapshotState, "records");
  assert.equal(outcome.evidenceSnapshot.detailResolutionSource, "direct_navigation");
  assert.equal(outcome.evidenceSnapshot.detailPageUrl, detailUrl);
  assert.equal(outcome.evidenceSnapshot.clickEvidence.trusted, true);
  assert.equal(outcome.resultSnapshot.profile.name, "华强北高速吹风机源头工厂");
  assert.equal(tabs.get(1).url, compassUrl);
  assert.deepEqual(
    debuggerCommands.filter(({ method }) => method === "Input.dispatchMouseEvent").map(({ params }) => params.type),
    ["mouseMoved", "mousePressed", "mouseReleased"]
  );
  const mousePressedIndex = debuggerCommands.findIndex(
    ({ method, params }) => method === "Input.dispatchMouseEvent" && params.type === "mousePressed"
  );
  assert.equal(debuggerCommands[mousePressedIndex + 1]?.params?.type, "mouseReleased");
  assert.deepEqual(probeActions, ["arm", "read", "clear"]);
});

test("罗盘未收到可信详情点击时返回紧凑失败证据", async () => {
  const commands = [];
  const controller = CollectorPageCaptureController.create({
    attachDebugger: async () => {},
    compassDetailResolveTimeoutMs: 10,
    compassIdentityMainBridgeFile: "compass-identity-main-bridge.js",
    chrome: {
      debugger: { onEvent: { addListener: () => {}, removeListener: () => {} } },
      scripting: { executeScript: async () => {} },
      tabs: { get: async () => null, query: async () => [] },
    },
    collectorTaskPingMessage: "COLLECTOR_TASK_PING",
    detachDebugger: async () => {},
    sendDebuggerCommand: async (_tabId, method, params) => {
      commands.push({ method, params });
      if (method !== "Runtime.evaluate") return {};
      const action = compassProbeAction(params.expression);
      return { result: { value: action === "arm"
        ? { phase: "armed", targetMatched: true, trusted: false, eventTypes: [], rowIndex: 0, contextLost: false }
        : { phase: "dispatching", targetMatched: true, trusted: false, eventTypes: ["mousedown"], rowIndex: 0, contextLost: false } } };
    },
    sendTabMessage: async (_tabId, message) => message.type === "COLLECTOR_TASK_PING"
      ? { ok: true }
      : { ok: true, data: { detail: {}, clickTarget: compassClickTarget() } },
    wait: () => new Promise((resolve) => setTimeout(resolve, 1)),
  });

  const outcome = await controller.captureCollectorTaskForTab(
    { id: 1, url: "https://compass.jinritemai.com/shop/chance/rank-talent" },
    { target: { name: "华强北高速吹风机源头工厂", targetKind: "enterprise" } },
    "compass"
  );

  assert.equal(outcome.failure.errorCode, "COMPASS_DETAIL_CLICK_NOT_DELIVERED");
  assert.deepEqual(outcome.evidenceSnapshot.clickEvidence.eventTypes, ["mousedown"]);
  assert.equal(outcome.evidenceSnapshot.clickEvidence.trusted, false);
  assert.deepEqual(
    commands.filter(({ method }) => method === "Input.dispatchMouseEvent").map(({ params }) => params.type),
    ["mouseMoved", "mousePressed", "mouseReleased"]
  );
});

test("罗盘 CDP 无法接管时返回 DEBUGGER_UNAVAILABLE", async () => {
  const controller = CollectorPageCaptureController.create({
    attachDebugger: async () => { throw new Error("Another debugger is already attached"); },
    compassIdentityMainBridgeFile: "compass-identity-main-bridge.js",
    chrome: {
      scripting: { executeScript: async () => {} },
      tabs: { query: async () => [] },
    },
    collectorTaskPingMessage: "COLLECTOR_TASK_PING",
    sendTabMessage: async () => ({ ok: true }),
  });

  const outcome = await controller.captureCollectorTaskForTab(
    { id: 1, url: "https://compass.jinritemai.com/shop/chance/rank-talent" },
    { target: { name: "华强北高速吹风机源头工厂", targetKind: "enterprise" } },
    "compass"
  );

  assert.equal(outcome.failure.errorCode, "COMPASS_DETAIL_DEBUGGER_UNAVAILABLE");
  assert.equal(outcome.evidenceSnapshot.clickEvidence.phase, "debugger_unavailable");
});

test("罗盘目标行准备超时时，不把未点击误报为详情未跳转", async () => {
  const commands = [];
  const controller = CollectorPageCaptureController.create({
    attachDebugger: async () => {},
    compassDetailPrepareTimeoutMs: 10,
    compassIdentityMainBridgeFile: "compass-identity-main-bridge.js",
    chrome: {
      debugger: { onEvent: { addListener: () => {}, removeListener: () => {} } },
      scripting: { executeScript: async () => {} },
      tabs: { get: async () => null, query: async () => [] },
    },
    collectorTaskPingMessage: "COLLECTOR_TASK_PING",
    detachDebugger: async () => {},
    sendDebuggerCommand: async (_tabId, method) => {
      commands.push(method);
      return {};
    },
    sendTabMessage: async (_tabId, message) => {
      if (message.type === "COLLECTOR_TASK_PING") return { ok: true };
      return new Promise(() => {});
    },
    wait: async () => {},
  });

  const outcome = await controller.captureCollectorTaskForTab(
    { id: 1, url: "https://compass.jinritemai.com/shop/chance/rank-talent" },
    { target: { name: "华强北高速吹风机源头工厂", targetKind: "enterprise" } },
    "compass"
  );

  assert.equal(outcome.failure.errorCode, "COMPASS_DETAIL_TARGET_PREPARE_TIMEOUT");
  assert.equal(outcome.evidenceSnapshot.clickEvidence.phase, "target_prepare_timeout");
  assert.deepEqual(
    commands.filter((method) => method === "Input.dispatchMouseEvent"),
    []
  );
});

test("罗盘可信点击后唯一新增的无 opener 详情页不能证明归属", async () => {
  const compassUrl = "https://compass.jinritemai.com/shop/chance/rank-talent";
  const orphanDetailUrl = "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=v2_orphan";
  let orphanAppeared = false;
  let nextTabId = 3;
  const controller = CollectorPageCaptureController.create({
    attachDebugger: async () => {},
    compassDetailResolveTimeoutMs: 10,
    compassIdentityMainBridgeFile: "compass-identity-main-bridge.js",
    chrome: {
      debugger: { onEvent: { addListener: () => {}, removeListener: () => {} } },
      scripting: { executeScript: async () => {} },
      tabs: {
        create: async ({ url, windowId }) => ({ id: nextTabId++, url, windowId, status: "complete" }),
        get: async (tabId) => tabId === 1
          ? { id: 1, url: compassUrl }
          : { id: tabId, url: orphanDetailUrl, status: "complete" },
        query: async () => [
          { id: 1, url: compassUrl },
          ...(orphanAppeared ? [{ id: 2, url: orphanDetailUrl }] : []),
        ],
        remove: async () => {},
      },
    },
    collectorTaskPingMessage: "COLLECTOR_TASK_PING",
    detachDebugger: async () => {},
    sendDebuggerCommand: async (_tabId, method, params) => {
      if (method === "Input.dispatchMouseEvent" && params.type === "mouseReleased") {
        orphanAppeared = true;
      }
      if (method !== "Runtime.evaluate") return {};
      const action = compassProbeAction(params.expression);
      return { result: { value: action === "arm"
        ? { phase: "armed", targetMatched: true, trusted: false, eventTypes: [], rowIndex: 0, contextLost: false }
        : { phase: "delivered", targetMatched: true, trusted: true, eventTypes: ["pointerdown", "mousedown", "mouseup", "click"], rowIndex: 0, contextLost: false } } };
    },
    sendTabMessage: async (_tabId, message) => {
      if (message.type === "COLLECTOR_TASK_PING") return { ok: true };
      if (message.type === "COLLECTOR_TASK_OPEN_COMPASS_DETAIL") {
        return { ok: true, data: { detail: {}, clickTarget: compassClickTarget() } };
      }
      return {
        ok: true,
        data: {
          kind: "profile_detail",
          payload: { sceneTable: { completeness: "complete", rows: [["2026-08-13"]], rowCount: 1 } },
        },
      };
    },
    wait: () => new Promise((resolve) => setTimeout(resolve, 1)),
  });

  const outcome = await controller.captureCollectorTaskForTab(
    { id: 1, url: "https://compass.jinritemai.com/shop/chance/rank-talent" },
    { target: { name: "华强北高速吹风机源头工厂", targetKind: "enterprise" } },
    "compass"
  );

  assert.equal(outcome.failure.errorCode, "COMPASS_DETAIL_NO_TRANSITION");
  assert.equal(nextTabId, 3, "unrelated page must not cause another page to open");
});

test("罗盘可信点击后出现多个无 opener 详情页时保持失败，避免错采", async () => {
  const compassUrl = "https://compass.jinritemai.com/shop/chance/rank-talent";
  let detailTabsAppeared = false;
  const controller = CollectorPageCaptureController.create({
    attachDebugger: async () => {},
    compassDetailResolveTimeoutMs: 10,
    compassIdentityMainBridgeFile: "compass-identity-main-bridge.js",
    chrome: {
      debugger: { onEvent: { addListener: () => {}, removeListener: () => {} } },
      scripting: { executeScript: async () => {} },
      tabs: {
        get: async () => ({ id: 1, url: compassUrl }),
        query: async () => [
          { id: 1, url: compassUrl },
          ...(detailTabsAppeared ? [
            { id: 2, url: "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=v2_first" },
            { id: 3, url: "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=v2_second" },
          ] : []),
        ],
      },
    },
    collectorTaskPingMessage: "COLLECTOR_TASK_PING",
    detachDebugger: async () => {},
    sendDebuggerCommand: async (_tabId, method, params) => {
      if (method === "Input.dispatchMouseEvent" && params.type === "mouseReleased") {
        detailTabsAppeared = true;
      }
      if (method !== "Runtime.evaluate") return {};
      const action = compassProbeAction(params.expression);
      return { result: { value: action === "arm"
        ? { phase: "armed", targetMatched: true, trusted: false, eventTypes: [], rowIndex: 0, contextLost: false }
        : { phase: "delivered", targetMatched: true, trusted: true, eventTypes: ["pointerdown", "mousedown", "mouseup", "click"], rowIndex: 0, contextLost: false } } };
    },
    sendTabMessage: async (_tabId, message) => message.type === "COLLECTOR_TASK_PING"
      ? { ok: true }
      : { ok: true, data: { detail: {}, clickTarget: compassClickTarget() } },
    wait: () => new Promise((resolve) => setTimeout(resolve, 1)),
  });

  const outcome = await controller.captureCollectorTaskForTab(
    { id: 1, url: compassUrl },
    { target: { name: "华强北高速吹风机源头工厂", targetKind: "enterprise" } },
    "compass"
  );

  assert.equal(outcome.failure.errorCode, "COMPASS_DETAIL_NO_TRANSITION");
  assert.equal(outcome.evidenceSnapshot.clickEvidence.trusted, true);
  assert.equal(outcome.evidenceSnapshot.clickEvidence.targetMatched, true);
});

test("罗盘当前标签直跳销毁旧 document 时保留部分证据并继续采集", async () => {
  const compassUrl = "https://compass.jinritemai.com/shop/chance/rank-talent";
  const detailUrl = "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=v2_same_tab";
  const tabs = new Map([[1, { id: 1, windowId: 8, status: "complete", url: compassUrl }]]);
  let nextTabId = 2;
  const controller = CollectorPageCaptureController.create({
    attachDebugger: async () => {},
    compassIdentityMainBridgeFile: "compass-identity-main-bridge.js",
    chrome: {
      debugger: { onEvent: { addListener: () => {}, removeListener: () => {} } },
      scripting: { executeScript: async () => {} },
      tabs: {
        create: async ({ url, windowId }) => {
          const detailTab = { id: nextTabId++, windowId, status: "complete", url };
          tabs.set(detailTab.id, detailTab);
          return detailTab;
        },
        get: async (tabId) => tabs.get(tabId) || null,
        query: async () => [...tabs.values()],
        remove: async (tabId) => { tabs.delete(tabId); },
      },
    },
    collectorTaskPingMessage: "COLLECTOR_TASK_PING",
    detachDebugger: async () => {},
    sendDebuggerCommand: async (tabId, method, params) => {
      if (method === "Runtime.evaluate") {
        const action = compassProbeAction(params.expression);
        if (action === "read" && tabs.get(tabId)?.url === compassUrl) {
          return { result: { value: { phase: "dispatching", targetMatched: true, trusted: true, eventTypes: ["pointerdown", "mousedown"], rowIndex: 0, contextLost: false } } };
        }
        if (action === "read") throw new Error("Execution context was destroyed");
        if (action === "clear") throw new Error("Execution context was destroyed");
        return { result: { value: { phase: "armed", targetMatched: true, trusted: false, eventTypes: [], rowIndex: 0, contextLost: false } } };
      }
      if (method === "Input.dispatchMouseEvent" && params.type === "mouseReleased") {
        tabs.set(tabId, { id: tabId, windowId: 8, status: "complete", url: detailUrl });
      }
      return {};
    },
    sendTabMessage: async (_tabId, message) => {
      if (message.type === "COLLECTOR_TASK_PING") return { ok: true };
      if (message.type === "COLLECTOR_TASK_OPEN_COMPASS_DETAIL") {
        return { ok: true, data: { detail: {}, clickTarget: compassClickTarget() } };
      }
      return {
        ok: true,
        data: {
          kind: "profile_detail",
          payload: { sceneTable: { completeness: "complete", rows: [["2026-08-13"]], rowCount: 1 } },
        },
      };
    },
    wait: () => new Promise((resolve) => setTimeout(resolve, 1)),
  });

  const outcome = await controller.captureCollectorTaskForTab(
    tabs.get(1),
    { target: { name: "华强北高速吹风机源头工厂", targetKind: "enterprise" } },
    "compass"
  );

  assert.equal(outcome.resultSnapshot.snapshotState, "records");
  assert.equal(outcome.evidenceSnapshot.detailResolutionSource, "direct_navigation");
  assert.equal(outcome.evidenceSnapshot.clickEvidence.contextLost, true);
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
