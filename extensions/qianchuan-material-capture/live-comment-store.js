// 直播评论采集 store：归一化 (normalize)、去重追加 (appendBatch)、导出渲染 (render)。
// UMD 纯逻辑模块：background 通过 importScripts 挂到全局，node 测试直接 require。
(function initLiveCommentStore(root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
    return;
  }
  root.LiveCommentStore = factory();
})(typeof globalThis === "object" ? globalThis : self, function createLiveCommentStore() {
  // storage.local 中保存采集会话的 key (storage key)
  const STORAGE_KEY = "liveCommentCapture";
  // runtime 消息类型常量 (message types)
  const MESSAGE_TYPES = {
    BATCH: "LIVE_COMMENT_BATCH",
    START: "LIVE_COMMENT_START",
    STOP: "LIVE_COMMENT_STOP",
    STATUS: "LIVE_COMMENT_STATUS",
    EXPORT: "LIVE_COMMENT_EXPORT",
    CLEAR: "LIVE_COMMENT_CLEAR",
  };
  const SOURCE = "buyin_live_control";
  const SOURCE_LABEL = "百应直播中控台";

  function text(value) {
    return String(value ?? "").trim();
  }

  // 归一化单条评论；缺 commentId 或 content 的非法记录返回 null (invalid -> null)
  function normalizeComment(raw) {
    if (!raw || typeof raw !== "object") return null;
    const commentId = text(raw.commentId ?? raw.comment_id);
    const content = text(raw.content);
    if (!commentId || !content) return null;
    const type = Number(raw.type);
    return {
      commentId,
      uid: text(raw.uid),
      nickName: text(raw.nickName ?? raw.nick_name) || "匿名",
      content,
      type: Number.isFinite(type) ? type : null,
      receivedAt: text(raw.receivedAt),
    };
  }

  // 初始会话形状 (session shape)
  function createSession() {
    return {
      capturing: false,
      startedAt: null,
      source: SOURCE,
      comments: [],
      seenIds: [],
      lastReceivedAt: null,
    };
  }

  // 把 storage 里读出的数据整理成标准会话形状 (normalize stored session)
  function normalizeSession(raw) {
    if (!raw || typeof raw !== "object") return createSession();
    const comments = Array.isArray(raw.comments)
      ? raw.comments.map(normalizeComment).filter(Boolean)
      : [];
    return {
      capturing: Boolean(raw.capturing),
      startedAt: text(raw.startedAt) || null,
      source: text(raw.source) || SOURCE,
      comments,
      seenIds: comments.map((comment) => comment.commentId),
      lastReceivedAt: text(raw.lastReceivedAt) || null,
    };
  }

  // 追加一批评论：按 commentId 去重并保持到达顺序，返回新 session (dedupe + keep order)
  // 实际新增 ≥1 条时用批次 receivedAt 更新 lastReceivedAt；空批次/全重复不变。
  function appendBatch(session, batch) {
    const current = normalizeSession(session);
    const seen = new Set(current.seenIds);
    const receivedAt = text(batch?.receivedAt) || new Date().toISOString();
    const incoming = Array.isArray(batch?.comments) ? batch.comments : [];
    const comments = current.comments.slice();
    const seenIds = current.seenIds.slice();
    let appended = false;
    for (const raw of incoming) {
      const comment = normalizeComment(raw);
      if (!comment || seen.has(comment.commentId)) continue;
      // 评论本身没有时间戳，用批次到达时间作为到达时间 (arrival time)
      if (!comment.receivedAt) comment.receivedAt = receivedAt;
      seen.add(comment.commentId);
      comments.push(comment);
      seenIds.push(comment.commentId);
      appended = true;
    }
    return {
      ...current,
      comments,
      seenIds,
      lastReceivedAt: appended ? receivedAt : current.lastReceivedAt,
    };
  }

  function pad(value) {
    return String(value).padStart(2, "0");
  }

  function formatClock(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "--:--:--";
    return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }

  function formatDateTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "未知";
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${formatClock(value)}`;
  }

  function commentLine(comment) {
    // 评论内容里的换行压成空格，保证一条评论一行 (one line per comment)
    const content = String(comment.content || "").replace(/\r?\n/g, " ");
    return `[${formatClock(comment.receivedAt)}] ${comment.nickName}：${content}`;
  }

  // Markdown 导出：头部（来源、开始时间、评论数）+ 逐行评论 (markdown export)
  function renderMarkdown(session) {
    const current = normalizeSession(session);
    const lines = [
      "# 直播评论采集",
      "",
      `- 来源：${SOURCE_LABEL}`,
      `- 开始时间：${current.startedAt ? formatDateTime(current.startedAt) : "未开始"}`,
      `- 评论数：${current.comments.length}`,
      "",
    ];
    for (const comment of current.comments) {
      lines.push(`- ${commentLine(comment)}`);
    }
    return lines.join("\n");
  }

  // 纯文本导出：同样的行，无 Markdown 标记 (plain text export)
  function renderText(session) {
    const current = normalizeSession(session);
    const lines = [
      "直播评论采集",
      `来源：${SOURCE_LABEL}`,
      `开始时间：${current.startedAt ? formatDateTime(current.startedAt) : "未开始"}`,
      `评论数：${current.comments.length}`,
      "",
    ];
    for (const comment of current.comments) {
      lines.push(commentLine(comment));
    }
    return lines.join("\n");
  }

  return {
    STORAGE_KEY,
    MESSAGE_TYPES,
    SOURCE,
    normalizeComment,
    normalizeSession,
    createSession,
    appendBatch,
    renderMarkdown,
    renderText,
  };
});
