(function initLiveDashboardNetworkBridge() {
  const SOURCE = "qianchuan-material-capture-live-base-info";
  const EVENT_NAME = "qianchuan-live-base-info";
  const ATTRIBUTE_NAME = "data-qianchuan-live-base-info";
  const TARGET_PATH = "/compass_api/author/live/live_screen/live_base_info";
  const INSTALLED_KEY = "__qianchuanLiveDashboardNetworkBridgeInstalled";
  const WRAPPED_KEY = "__qianchuanLiveDashboardNetworkBridgeWrapped";

  if (window[INSTALLED_KEY]) return;
  window[INSTALLED_KEY] = true;

  function text(value) {
    return String(value || "").trim();
  }

  function roomIdFromUrl(value) {
    try {
      return new URL(String(value || ""), location.href).searchParams.get("room_id") || "";
    } catch {
      return "";
    }
  }

  function payloadFor(url, body) {
    if (!String(url || "").includes(TARGET_PATH)) return null;
    const data = body?.data;
    if (!data || typeof data !== "object") return null;
    const liveStartTime = text(data.live_start_time);
    const liveEndTime = text(data.live_end_time);
    if (!liveStartTime && !liveEndTime) return null;
    const status = Number(data.live_status);
    return {
      source: SOURCE,
      roomId: roomIdFromUrl(url),
      liveStartTime,
      liveEndTime,
      liveStatus: Number.isFinite(status) ? status : null,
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
    return markWrapped(async function qianchuanLiveDashboardFetch(...args) {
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
    return markWrapped(function qianchuanLiveDashboardOpen(method, url, ...rest) {
      this.__qianchuanLiveDashboardUrl = url;
      return openImpl.call(this, method, url, ...rest);
    });
  }

  function wrapXhrSend(sendImpl) {
    if (typeof sendImpl !== "function" || sendImpl[WRAPPED_KEY]) return sendImpl;
    return markWrapped(function qianchuanLiveDashboardSend(...args) {
      this.addEventListener(
        "loadend",
        () => {
          const url = this.__qianchuanLiveDashboardUrl || this.responseURL;
          if (!String(url || "").includes(TARGET_PATH)) return;
          publish(url, parseResponse(this.response));
        },
        { once: true }
      );
      return sendImpl.apply(this, args);
    });
  }

  // 罗盘会在启动后再次替换 fetch/XHR；用 setter 保留拦截而不触碰其请求签名逻辑。
  persistWrappedMethod(window, "fetch", wrapFetch);
  persistWrappedMethod(XMLHttpRequest.prototype, "open", wrapXhrOpen);
  persistWrappedMethod(XMLHttpRequest.prototype, "send", wrapXhrSend);
})();