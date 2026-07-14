(function initQianchuanDashboardNetworkBridge() {
  const SOURCE = "qianchuan-dashboard-network-bridge";
  const ATTRIBUTE_NAME = "data-qianchuan-dashboard-network";
  const EVENT_NAME = "qianchuan-dashboard-network";
  const INSTALLED_KEY = "__qianchuanDashboardNetworkBridgeInstalled";
  const WRAPPED_KEY = "__qianchuanDashboardNetworkBridgeWrapped";
  const TREND_PATH = "/ad/api/data/v1/common/statQuery";
  const ACTION_LOG_PATH = "/ad/api/data/v1/board/roi2Log";

  if (window[INSTALLED_KEY]) return;
  window[INSTALLED_KEY] = true;

  function parseBody(value) {
    if (!value) return {};
    if (typeof value === "string") {
      try { return JSON.parse(value); } catch { return {}; }
    }
    if (typeof value === "object" && typeof value.body === "string") return parseBody(value.body);
    return value && typeof value === "object" ? value : {};
  }

  function responseBody(value) {
    if (!value) return null;
    if (typeof value === "object") return value;
    try { return JSON.parse(value); } catch { return null; }
  }

  function currentState() {
    try {
      const raw = document.documentElement?.getAttribute(ATTRIBUTE_NAME);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function publish(type, payload) {
    if (!document.documentElement) return;
    const next = {
      source: SOURCE,
      availability: "available",
      ...currentState(),
      [type]: payload,
      receivedAt: new Date().toISOString(),
    };
    document.documentElement.setAttribute(ATTRIBUTE_NAME, JSON.stringify(next));
    document.dispatchEvent(new CustomEvent(EVENT_NAME));
  }

  function summarizeTrend(body) {
    const stats = body?.data?.StatsData || body?.StatsData || {};
    const rows = Array.isArray(stats.Rows) ? stats.Rows : [];
    return {
      availability: rows.length ? "available" : "no_records",
      receivedAt: new Date().toISOString(),
      rows,
      totals: stats.Totals || {},
    };
  }

  function summarizeActionLog(body) {
    const data = body?.data;
    const rows = Array.isArray(data?.rows) ? data.rows : Array.isArray(data) ? data : [];
    return {
      availability: rows.length ? "available" : "no_records",
      receivedAt: new Date().toISOString(),
      rows,
    };
  }

  function classify(url, requestBody) {
    const target = String(url || "");
    if (target.includes(ACTION_LOG_PATH)) return "actionLog";
    if (target.includes(TREND_PATH) && String(requestBody?.reqFrom || "") === "totalTrend") return "totalTrend";
    return "";
  }

  function publishResponse(url, requestBody, response) {
    const type = classify(url, requestBody);
    const body = responseBody(response);
    if (!type || !body) return;
    publish(type, type === "totalTrend" ? summarizeTrend(body) : summarizeActionLog(body));
  }

  function markWrapped(wrapper) {
    try { Object.defineProperty(wrapper, WRAPPED_KEY, { value: true }); } catch {}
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
      get() { return current; },
      set(next) { current = next?.[WRAPPED_KEY] ? next : wrap(next); },
    });
  }

  function wrapFetch(fetchImpl) {
    if (typeof fetchImpl !== "function" || fetchImpl[WRAPPED_KEY]) return fetchImpl;
    return markWrapped(async function qianchuanDashboardFetch(...args) {
      const response = await fetchImpl.apply(this, args);
      const request = args[0];
      const options = args[1] || {};
      const url = typeof request === "string" ? request : request?.url || response.url;
      const requestBody = parseBody(options.body || request?.body);
      if (classify(url, requestBody)) {
        response.clone().json().then((body) => publishResponse(url, requestBody, body)).catch(() => {});
      }
      return response;
    });
  }

  function wrapXhrOpen(openImpl) {
    if (typeof openImpl !== "function" || openImpl[WRAPPED_KEY]) return openImpl;
    return markWrapped(function qianchuanDashboardOpen(method, url, ...rest) {
      this.__qianchuanDashboardUrl = url;
      return openImpl.call(this, method, url, ...rest);
    });
  }

  function wrapXhrSend(sendImpl) {
    if (typeof sendImpl !== "function" || sendImpl[WRAPPED_KEY]) return sendImpl;
    return markWrapped(function qianchuanDashboardSend(body, ...rest) {
      const requestBody = parseBody(body);
      this.addEventListener("loadend", () => {
        publishResponse(this.__qianchuanDashboardUrl || this.responseURL, requestBody, this.response);
      }, { once: true });
      return sendImpl.call(this, body, ...rest);
    });
  }

  persistWrappedMethod(window, "fetch", wrapFetch);
  persistWrappedMethod(XMLHttpRequest.prototype, "open", wrapXhrOpen);
  persistWrappedMethod(XMLHttpRequest.prototype, "send", wrapXhrSend);
})();
