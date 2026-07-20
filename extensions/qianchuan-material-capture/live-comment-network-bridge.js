// 直播评论采集 network bridge（MAIN world，document_start）：
// 包装页面自身的 fetch/XHR，拦截百应直播中控台的评论轮询响应 (/api/anchor/comment/info)，
// 归一化后通过 attribute + CustomEvent 发布给隔离世界的 collector。
(function initLiveCommentNetworkBridge() {
  const SOURCE = "live-comment-capture";
  const EVENT_NAME = "live-comment-capture-batch";
  const ATTRIBUTE_NAME = "data-live-comment-capture";
  const TARGET_PATH = "/api/anchor/comment/info";
  const INSTALLED_KEY = "__liveCommentNetworkBridgeInstalled";
  const WRAPPED_KEY = "__liveCommentNetworkBridgeWrapped";

  if (window[INSTALLED_KEY]) return;
  window[INSTALLED_KEY] = true;

  function text(value) {
    return String(value ?? "").trim();
  }

  // 归一化单条评论；缺 comment_id 或 content 的记录丢弃 (drop invalid)
  function normalizeComment(raw) {
    if (!raw || typeof raw !== "object") return null;
    const commentId = text(raw.comment_id ?? raw.commentId);
    const content = text(raw.content);
    if (!commentId || !content) return null;
    const type = Number(raw.type);
    return {
      commentId,
      uid: text(raw.uid),
      nickName: text(raw.nick_name ?? raw.nickName),
      content,
      type: Number.isFinite(type) ? type : null,
    };
  }

  function payloadFor(url, body) {
    if (!String(url || "").includes(TARGET_PATH)) return null;
    const data = body?.data;
    if (!data || typeof data !== "object") return null;
    const commentInfos = Array.isArray(data.comment_infos) ? data.comment_infos : [];
    return {
      source: SOURCE,
      comments: commentInfos.map(normalizeComment).filter(Boolean),
      isLiving: Boolean(data.is_living),
      receivedAt: new Date().toISOString(),
    };
  }

  function publish(url, body) {
    const payload = payloadFor(url, body);
    if (!payload || !document.documentElement) return;
    document.documentElement.setAttribute(ATTRIBUTE_NAME, JSON.stringify(payload));
    document.dispatchEvent(new CustomEvent(EVENT_NAME));
  }

  function parseResponse(value) {
    if (!value) return null;
    if (typeof value === "object") return value;
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }

  function markWrapped(wrapper) {
    try {
      Object.defineProperty(wrapper, WRAPPED_KEY, { value: true });
    } catch {}
    return wrapper;
  }

  function persistWrappedMethod(target, key, wrap) {
    const descriptor = Object.getOwnPropertyDescriptor(target, key);
    let current = wrap(target[key]);
    if (!descriptor?.configurable) {
      target[key] = current;
      return;
    }
    Object.defineProperty(target, key, {
      configurable: true,
      enumerable: descriptor.enumerable !== false,
      get() {
        return current;
      },
      set(next) {
        current = next?.[WRAPPED_KEY] ? next : wrap(next);
      },
    });
  }

  function wrapFetch(fetchImpl) {
    if (typeof fetchImpl !== "function" || fetchImpl[WRAPPED_KEY]) return fetchImpl;
    return markWrapped(async function liveCommentCaptureFetch(...args) {
      const response = await fetchImpl.apply(this, args);
      const url = typeof args[0] === "string" ? args[0] : args[0]?.url || response.url;
      if (String(url || "").includes(TARGET_PATH)) {
        response
          .clone()
          .json()
          .then((body) => publish(url, body))
          .catch(() => {});
      }
      return response;
    });
  }

  function wrapXhrOpen(openImpl) {
    if (typeof openImpl !== "function" || openImpl[WRAPPED_KEY]) return openImpl;
    return markWrapped(function liveCommentCaptureOpen(method, url, ...rest) {
      this.__liveCommentCaptureUrl = url;
      return openImpl.call(this, method, url, ...rest);
    });
  }

  function wrapXhrSend(sendImpl) {
    if (typeof sendImpl !== "function" || sendImpl[WRAPPED_KEY]) return sendImpl;
    return markWrapped(function liveCommentCaptureSend(...args) {
      this.addEventListener(
        "loadend",
        () => {
          const url = this.__liveCommentCaptureUrl || this.responseURL;
          if (!String(url || "").includes(TARGET_PATH)) return;
          publish(url, parseResponse(this.response));
        },
        { once: true }
      );
      return sendImpl.apply(this, args);
    });
  }

  // 页面框架可能在启动后再次替换 fetch/XHR；用 setter 保留拦截而不触碰其请求签名逻辑。
  persistWrappedMethod(window, "fetch", wrapFetch);
  persistWrappedMethod(XMLHttpRequest.prototype, "open", wrapXhrOpen);
  persistWrappedMethod(XMLHttpRequest.prototype, "send", wrapXhrSend);
})();
