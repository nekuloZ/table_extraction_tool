// 只合并同一 document 正在进行的脚本初始化；不缓存 tab 的永久就绪状态。
(function initialize(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.ContentScriptInjection = api;
})(globalThis, function createApi() {
  function create({ chrome, files, version }) {
    const pending = new Map();
    const failure = (code, message) => Object.assign(new Error(message), { code });
    async function probe(tabId) {
      const results = await chrome.scripting.executeScript({
        target: { tabId },
        func: () => ({
          state: globalThis.__jarvisContentScriptInitialization || null,
          legacy: typeof BROWSER_EXTENSION_VERSION !== "undefined",
          runtimeActive: Boolean(chrome.runtime?.id),
        }),
      });
      const main = results?.find((item) => item.frameId === 0);
      if (!main?.documentId) throw failure("CONTENT_DOCUMENT_UNAVAILABLE", "无法确认当前页面文档，请刷新后重试");
      return main;
    }
    async function ensure(tabId) {
      if (!Number.isInteger(tabId)) throw failure("CONTENT_DOCUMENT_UNAVAILABLE", "没有可初始化的页面");
      const before = await probe(tabId);
      const state = before.result?.state;
      if (before.result?.runtimeActive !== true || (state && state.version !== version)
        || (!state && before.result?.legacy)) {
        throw failure("CONTENT_SCRIPT_REFRESH_REQUIRED", "页面仍使用旧版或失效脚本，请刷新当前页面");
      }
      if (state?.status === "ready") return;
      const key = `${tabId}:${before.documentId}`;
      if (pending.has(key)) return pending.get(key);
      const operation = (async () => {
        await chrome.scripting.executeScript({ target: { tabId, documentIds: [before.documentId] }, files });
        const after = await probe(tabId);
        if (after.documentId !== before.documentId) {
          throw failure("CONTENT_DOCUMENT_CHANGED", "初始化期间页面已跳转，请重新核验");
        }
        if (after.result?.runtimeActive !== true || after.result?.state?.version !== version
          || after.result?.state?.status !== "ready") {
          throw failure("CONTENT_SCRIPT_NOT_READY", "页面脚本未完成初始化，请刷新后重试");
        }
      })();
      pending.set(key, operation);
      try { return await operation; }
      finally { if (pending.get(key) === operation) pending.delete(key); }
    }
    return { ensure };
  }
  return { create };
});
