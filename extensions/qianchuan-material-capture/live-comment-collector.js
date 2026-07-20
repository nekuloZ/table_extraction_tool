// 直播评论采集 collector（隔离世界）：监听 MAIN world bridge 发布的评论批次，
// 从 attribute 读出 payload 后转发给 background。bridge 只注册在百应直播中控台页面，
// 其他页面不会触发该事件，无需额外过滤。
(function initLiveCommentCollector() {
  const EVENT_NAME = "live-comment-capture-batch";
  const ATTRIBUTE_NAME = "data-live-comment-capture";
  const MESSAGE_TYPE = "LIVE_COMMENT_BATCH";
  const INSTALLED_KEY = "__liveCommentCollectorInstalled";

  if (window[INSTALLED_KEY]) return;
  window[INSTALLED_KEY] = true;

  document.addEventListener(EVENT_NAME, () => {
    const raw = document.documentElement?.getAttribute(ATTRIBUTE_NAME);
    if (!raw) return;
    let payload = null;
    try {
      payload = JSON.parse(raw);
    } catch {
      return;
    }
    if (!payload || typeof payload !== "object") return;
    try {
      chrome.runtime.sendMessage({ type: MESSAGE_TYPE, payload }, () => {
        // 读取 lastError，避免 background 未监听时出现未处理告警 (swallow lastError)
        void chrome.runtime.lastError;
      });
    } catch {}
  });
})();
