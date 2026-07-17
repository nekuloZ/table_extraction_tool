(function initBrowserSessionBindingWizardView(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.BrowserSessionBindingWizardView = api;
})(typeof globalThis === "object" ? globalThis : self, function createBindingWizardViewApi() {
  const CONTENT = Object.freeze({
    reserved: {
      title: "数据连接已预留",
      detail: "准备打开独立会话并完成插件识别。",
      primaryLabel: "打开独立会话",
      tone: "pending",
    },
    pairing_pending: {
      title: "等待独立会话识别",
      detail: "独立 Chrome 会话已打开；插件会自动完成识别，无需返回复制配对码。",
      primaryLabel: "打开独立会话",
      tone: "pending",
    },
    pairing_expired: {
      title: "本次识别已过期",
      detail: "独立会话和登录状态仍保留，重新生成一次识别链接即可继续。",
      primaryLabel: "重新识别会话",
      tone: "danger",
    },
    claiming: {
      title: "正在绑定独立会话",
      detail: "已识别插件，正在把该会话绑定到预留的数据连接。",
      primaryLabel: "检查连接状态",
      tone: "pending",
    },
    claim_failed: {
      title: "会话绑定失败",
      detail: "将在同一个独立会话中重新识别并认领，不会新建会话或清除登录状态。",
      primaryLabel: "重试绑定",
      tone: "danger",
    },
    bound_pending_page: {
      title: "会话已绑定，等待实际页面",
      detail: "请在独立会话中登录正确账号并打开对应业务页面，插件会自动连接当前页。",
      primaryLabel: "打开独立会话",
      tone: "pending",
    },
    ready: {
      title: "数据连接已完成",
      detail: "独立会话、数据连接和实际业务页面已经闭环绑定。",
      primaryLabel: "打开已连接页面",
      tone: "success",
    },
  });

  const ERROR_COPY = Object.freeze({
    native_agent_unavailable: "本机会话代理不可用，请安装或启动会话代理后检查状态。",
    extension_not_detected: "独立会话打开超过 30 秒仍未识别插件，请确认该会话已加载最新版扩展。",
    pairing_expired: "识别链接已超过 10 分钟，请重新识别会话。",
    connection_conflict: "这条数据连接已被其他会话或电脑占用，请先解除原绑定。",
    device_not_authorized: "当前电脑尚未获得系统授权，请先完成设备授权。",
    claim_network_failed: "认领数据连接时网络失败，网络恢复后可重试绑定。",
    claim_failed: "认领数据连接失败，请检查状态后重试。",
    page_not_connected: "会话已绑定，但还没有连接实际业务页面。",
  });

  function stepStatus(state, index) {
    const order = {
      reserved: 0,
      pairing_pending: 1,
      pairing_expired: 1,
      claiming: 1,
      claim_failed: 1,
      bound_pending_page: 2,
      ready: 3,
    };
    const completed = order[state] || 0;
    if (index < completed) return "done";
    if (index === completed && ["pairing_expired", "claim_failed"].includes(state)) return "error";
    if (index === completed && state !== "ready") return "active";
    return state === "ready" ? "done" : "pending";
  }

  function buildBindingWizardView(view = {}, facts = {}) {
    const state = String(view.state || "reserved");
    const content = CONTENT[state] || CONTENT.reserved;
    const intent = facts.bindingIntent || {};
    const detail = intent.errorMessage && state === "claim_failed"
      ? String(intent.errorMessage)
      : content.detail;
    return {
      state,
      title: content.title,
      detail,
      primaryLabel: content.primaryLabel,
      primaryAction: String(view.primaryAction || "check_status"),
      tone: content.tone,
      shouldPoll: Boolean(view.shouldPoll),
      showExtensionHelp: Boolean(view.showExtensionHelp),
      helpText: view.showExtensionHelp ? ERROR_COPY.extension_not_detected : "",
      errorText: view.errorCode ? ERROR_COPY[view.errorCode] || ERROR_COPY.claim_failed : "",
      steps: [
        { index: 0, title: "预留数据连接", status: stepStatus(state, 0) },
        { index: 1, title: "绑定独立会话", status: stepStatus(state, 1) },
        { index: 2, title: "连接实际页面", status: stepStatus(state, 2) },
      ],
    };
  }

  return { buildBindingWizardView, ERROR_COPY };
});
