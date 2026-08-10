// 浏览器截图与 CDP 基础设施：不关心业务页面或任务，只处理标签页、窗口与 debugger 生命周期。
(function initBrowserCaptureController(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.BrowserCaptureController = api;
})(typeof globalThis === "object" ? globalThis : self, function createBrowserCaptureControllerApi() {
  function create(dependencies = {}) {
    const {
      chrome,
      debuggerProtocolVersion = "1.3",
      screenshotFocusSettleMs = 600,
      screenshotRetryDelaysMs = [1200, 2000, 3200, 5000],
      wait,
      waitForTabComplete,
    } = dependencies;

    function captureVisibleTab(windowId, options = { format: "png" }) {
      return new Promise((resolve, reject) => {
        chrome.tabs.captureVisibleTab(windowId, options, (dataUrl) => {
          const lastError = chrome.runtime.lastError;
          if (lastError) {
            reject(new Error(lastError.message));
            return;
          }
          if (!dataUrl) {
            reject(new Error("截图失败：浏览器没有返回图片数据"));
            return;
          }
          resolve(dataUrl);
        });
      });
    }

    function debuggerTarget(tabId) {
      return { tabId };
    }

    function attachDebugger(tabId) {
      return new Promise((resolve, reject) => {
        if (!chrome.debugger?.attach) {
          reject(new Error("当前插件没有 debugger 权限，请重新加载扩展。"));
          return;
        }
        chrome.debugger.attach(debuggerTarget(tabId), debuggerProtocolVersion, () => {
          const lastError = chrome.runtime.lastError;
          if (lastError) {
            reject(new Error(lastError.message));
            return;
          }
          resolve();
        });
      });
    }

    function detachDebugger(tabId) {
      return new Promise((resolve) => {
        if (!chrome.debugger?.detach) {
          resolve();
          return;
        }
        chrome.debugger.detach(debuggerTarget(tabId), () => resolve());
      });
    }

    function sendDebuggerCommand(tabId, method, params = {}) {
      return new Promise((resolve, reject) => {
        chrome.debugger.sendCommand(debuggerTarget(tabId), method, params, (result) => {
          const lastError = chrome.runtime.lastError;
          if (lastError) {
            reject(new Error(lastError.message));
            return;
          }
          resolve(result || {});
        });
      });
    }

    function debuggerCaptureErrorMessage(error) {
      const message = error?.message || "CDP 截图失败";
      if (/Another debugger is already attached/i.test(message)) {
        return "当前标签页已经被 DevTools 或其他调试器占用，请关闭该页开发者工具后重试";
      }
      if (/Cannot access|not permitted|permission/i.test(message)) {
        return "插件没有 debugger 权限，请重新加载最新版扩展并允许调试权限";
      }
      if (/No tab with id|Cannot find context|Target closed/i.test(message)) {
        return "目标标签页已关闭或被浏览器丢弃，请重新打开页面后重试";
      }
      return message;
    }

    async function captureTabWithDebugger(tabId, options = {}) {
      if (!tabId) throw new Error("没有找到可截图的标签页");
      let attached = false;
      try {
        await attachDebugger(tabId);
        attached = true;
        await sendDebuggerCommand(tabId, "Page.enable").catch(() => {});
        const result = await sendDebuggerCommand(tabId, "Page.captureScreenshot", {
          format: "png",
          fromSurface: true,
          ...options,
        });
        if (!result?.data) throw new Error("CDP 截图失败：浏览器没有返回图片数据");
        return `data:image/png;base64,${result.data}`;
      } catch (error) {
        throw new Error(`后台截图失败：${debuggerCaptureErrorMessage(error)}`);
      } finally {
        if (attached) await detachDebugger(tabId);
      }
    }

    async function focusTabForVisibleCapture(tab, attempt = 0) {
      if (!tab?.id) throw new Error("没有找到可截图的标签页");
      const latestTab = await chrome.tabs.get(tab.id).catch(() => tab);
      const windowId = latestTab?.windowId || tab.windowId;
      if (!windowId) throw new Error("没有找到可截图的浏览器窗口");

      const currentWindow = await chrome.windows.get(windowId).catch(() => null);
      if (currentWindow?.state === "minimized") {
        await chrome.windows.update(windowId, { state: "normal", focused: true }).catch(() => {});
        await wait(screenshotFocusSettleMs);
      } else {
        await chrome.windows.update(windowId, { focused: true }).catch(() => {});
      }

      await chrome.tabs.update(latestTab.id || tab.id, { active: true }).catch(() => {});
      await chrome.windows.update(windowId, { focused: true }).catch(() => {});
      const readyTab = await waitForTabComplete(latestTab.id || tab.id, 12 * 1000);
      await wait(screenshotFocusSettleMs + attempt * 450);
      return readyTab?.id ? readyTab : latestTab;
    }

    function screenshotFailureMessage(error, retryCount) {
      const message = error?.message || "浏览器没有返回图片数据";
      const hint = /image readback failed/i.test(message)
        ? "；插件已重新聚焦窗口/标签页并等待页面稳定后重试"
        : "";
      return `截图失败：${message}${hint}；已自动重试 ${retryCount} 次`;
    }

    async function captureVisibleTabWithRetry(target, options = { format: "png" }) {
      const hasTabTarget = typeof target === "object" && target !== null;
      let tab = hasTabTarget ? target : null;
      let windowId = hasTabTarget ? target.windowId : target;
      let lastError = null;
      for (let attempt = 0; attempt <= screenshotRetryDelaysMs.length; attempt += 1) {
        if (attempt > 0) await wait(screenshotRetryDelaysMs[attempt - 1]);
        try {
          if (tab) {
            tab = await focusTabForVisibleCapture(tab, attempt);
            windowId = tab.windowId || windowId;
          } else if (windowId && chrome.windows?.update) {
            await chrome.windows.update(windowId, { focused: true }).catch(() => {});
            await wait(screenshotFocusSettleMs + attempt * 450);
          }
          return await captureVisibleTab(windowId, options);
        } catch (error) {
          lastError = error;
        }
      }
      throw new Error(screenshotFailureMessage(lastError, screenshotRetryDelaysMs.length));
    }

    return {
      attachDebugger,
      captureTabWithDebugger,
      captureVisibleTabWithRetry,
      debuggerCaptureErrorMessage,
      detachDebugger,
      sendDebuggerCommand,
    };
  }

  return { create };
});
