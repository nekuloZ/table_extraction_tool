// 直播评论业务控制器：storage、导出和评论 store 都由创建方显式注入。
(function initLiveCommentController(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.LiveCommentController = api;
})(typeof globalThis === "object" ? globalThis : self, function createLiveCommentControllerApi() {
  function create({ store, storage, downloadDataUrl, now = () => new Date() } = {}) {
    if (!store?.STORAGE_KEY || typeof store.normalizeSession !== "function") {
      throw new Error("直播评论 store 未就绪");
    }
    if (!storage?.get || !storage?.set) throw new Error("直播评论 storage 未就绪");
    if (typeof downloadDataUrl !== "function") throw new Error("直播评论下载器未就绪");

    async function readSession() {
      const result = await storage.get([store.STORAGE_KEY]);
      return store.normalizeSession(result?.[store.STORAGE_KEY]);
    }

    async function writeSession(session) {
      await storage.set({ [store.STORAGE_KEY]: session });
      return session;
    }

    function status(session) {
      return {
        capturing: Boolean(session?.capturing),
        count: Array.isArray(session?.comments) ? session.comments.length : 0,
        startedAt: session?.startedAt || null,
        lastReceivedAt: session?.lastReceivedAt || null,
      };
    }

    async function start() {
      const session = await readSession();
      const next = {
        ...session,
        capturing: true,
        startedAt: session.startedAt || now().toISOString(),
      };
      await writeSession(next);
      return status(next);
    }

    async function stop() {
      const session = await readSession();
      const next = { ...session, capturing: false };
      await writeSession(next);
      return status(next);
    }

    async function appendBatch(payload = {}) {
      const session = await readSession();
      if (!session.capturing) return status(session);
      const next = store.appendBatch(session, payload);
      await writeSession(next);
      return status(next);
    }

    function exportTimestamp(date = now()) {
      const pad = (value) => String(value).padStart(2, "0");
      return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
    }

    async function exportComments(payload = {}) {
      const session = await readSession();
      const format = payload.format === "txt" ? "txt" : "md";
      const body = format === "md" ? store.renderMarkdown(session) : store.renderText(session);
      const mime = format === "md" ? "text/markdown" : "text/plain";
      const url = `data:${mime};charset=utf-8,${encodeURIComponent(body)}`;
      const filename = `live-comments-${exportTimestamp()}.${format}`;
      await downloadDataUrl({ url, filename });
      return { filename, ...status(session) };
    }

    async function clear() {
      const session = store.createSession();
      await writeSession(session);
      return status(session);
    }

    return {
      appendBatch,
      clear,
      exportComments,
      readSession,
      start,
      status,
      stop,
    };
  }

  return { create };
});
