// 后台消息分派合同：MV3 service worker 通过 importScripts 装载，
// Node 测试可直接 require。业务模块只注册 message type，不自行监听 runtime。
(function initBackgroundDispatcher(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.BackgroundDispatcher = api;
})(typeof globalThis === "object" ? globalThis : self, function createBackgroundDispatcherApi() {
  function messageType(message) {
    return String(message?.type || "").trim();
  }

  function assertHandler(type, handler) {
    if (!type) throw new Error("后台消息类型不能为空");
    if (typeof handler !== "function") {
      throw new Error(`后台消息 ${type} 缺少处理函数`);
    }
  }

  function create({ onError } = {}) {
    const handlers = new Map();
    const errorResponse =
      typeof onError === "function"
        ? onError
        : (error) => ({ ok: false, error: error?.message || "插件后台处理失败" });

    function register(type, handler) {
      const normalizedType = String(type || "").trim();
      assertHandler(normalizedType, handler);
      if (handlers.has(normalizedType)) {
        throw new Error(`后台消息 ${normalizedType} 已注册`);
      }
      handlers.set(normalizedType, handler);
      return dispatcher;
    }

    function registerMany(routes = {}) {
      for (const [type, handler] of Object.entries(routes)) {
        register(type, handler);
      }
      return dispatcher;
    }

    // fallback 保留给尚未迁出的旧路由。它必须自己维持 sendResponse/return true
    // 语义；新模块只能使用 register，保证迁移时不会再新增 runtime listener。
    function handle(message, sender, sendResponse, fallback) {
      const type = messageType(message);
      if (!type) return false;
      const handler = handlers.get(type);
      if (!handler) {
        return typeof fallback === "function"
          ? fallback(message, sender, sendResponse)
          : false;
      }
      Promise.resolve(handler(message, sender))
        .then((response) => sendResponse(response))
        .catch((error) => sendResponse(errorResponse(error)));
      return true;
    }

    const dispatcher = {
      handle,
      has: (type) => handlers.has(String(type || "").trim()),
      messageTypes: () => Array.from(handlers.keys()),
      register,
      registerMany,
    };
    return dispatcher;
  }

  return { create };
});
