const RUN_LABELS = {
  queued: "等待采集",
  claimed: "采集中",
  retrying: "正在重试",
  succeeded: "采集完成",
  failed: "采集失败",
  login_required: "需要登录",
  paused_for_login: "等待重新登录",
  missed: "超时未执行",
};

const SESSION_LABELS = {
  ready: "可执行",
  offline: "终端离线",
  needs_login: "需要登录",
  unbound: "未绑定",
  disabled: "已停用",
};

const RECOVERY_PRESENTATION = {
  READY: { label: "可执行", detail: "会话已验证，可等待下一次定时采集。", actionLabel: "", tone: "success" },
  AUTH_REQUIRED: { label: "需要重新登录", detail: "请在指定采集电脑的采集终端登录抖店，终端会自动确认。", actionLabel: "查看登录恢复步骤", tone: "warning" },
  IDENTITY_MISMATCH: { label: "登录账号不匹配", detail: "请切换到绑定的抖店账号后重新验证，避免错账号采集。", actionLabel: "查看账号切换步骤", tone: "danger" },
  ACCESS_RESTRICTED: { label: "当前账号访问受限", detail: "登录不会解除限制，请查看受限原因或更换可用账号。", actionLabel: "查看受限原因", tone: "warning" },
  ROUTE_UNAVAILABLE: { label: "当前路径未开放", detail: "该会话仍保留；请检查目标类型、平台类目或平台能力。", actionLabel: "查看路径说明", tone: "warning" },
  OFFLINE: { label: "采集电脑离线", detail: "请确认指定采集电脑与终端在线后再刷新验证。", actionLabel: "查看终端检查步骤", tone: "warning" },
  VERSION_UNSUPPORTED: { label: "采集器需升级", detail: "请在指定采集电脑检查更新，完成后重新验证会话。", actionLabel: "查看终端更新步骤", tone: "warning" },
};

export function collectionTargetKindLabel(targetKind) {
  return targetKind === "enterprise" ? "企业号" : "达人号";
}

export function collectionRunLabel(status) {
  return RUN_LABELS[status] || status || "未知";
}

export function collectionRunTone(status) {
  if (status === "succeeded") return "success";
  if (["queued", "claimed", "retrying"].includes(status)) return "info";
  if (["login_required", "paused_for_login", "missed"].includes(status)) return "warning";
  if (status === "failed") return "danger";
  return "muted";
}

export function collectionRunSlaPresentation(run = {}) {
  if (!["queued", "claimed", "running", "retrying"].includes(String(run?.status || ""))) return null;
  const deadlineAt = run?.executionSlaAt || run?.execution_sla_at || null;
  if (!deadlineAt) {
    return { title: "会话队列", detail: "任务已入队，正在计算该会话的预计完成时间。", deadlineAt: null, tone: "info" };
  }
  return { title: "会话执行时限", detail: "按同一会话的排队顺序执行；超过时限仍未完成的每日任务会标记为“超时未执行”。", deadlineAt, tone: "info" };
}

export function collectionSessionLabel(status) {
  return SESSION_LABELS[status] || status || "未知";
}

export function collectionSessionRecovery(session = {}) {
  const status = String(session?.status || "").trim();
  const state = status === "ready"
    ? "READY"
    : String(session?.recovery?.state || "").trim().toUpperCase()
      || (status === "offline" ? "OFFLINE" : status === "needs_login" ? "AUTH_REQUIRED" : "READY");
  return { state, ...(RECOVERY_PRESENTATION[state] || RECOVERY_PRESENTATION.READY) };
}

export function collectionSessionRecoverySteps(session = {}) {
  const recovery = collectionSessionRecovery(session);
  const device = String(session?.deviceLabel || session?.recovery?.terminal?.deviceLabel || "指定采集电脑").trim();
  const actionSteps = {
    AUTH_REQUIRED: ["在独立浏览器容器中重新登录抖店。", "保持终端运行，等待它自动确认会话。"],
    IDENTITY_MISMATCH: ["在独立浏览器容器中切换到正确的抖店账号。", "保持终端运行，等待它自动确认会话。"],
    ACCESS_RESTRICTED: ["核对平台给出的访问限制或账号权限提示。", "限制解除前不要反复登录；需要时在终端创建新的独立会话。"],
    ROUTE_UNAVAILABLE: ["核对目标类型、平台类目与平台当前可用路径。", "路径恢复后由终端下次校验确认。"],
    OFFLINE: ["启动采集终端，并确认网络与浏览器容器仍在运行。", "终端恢复心跳后刷新本页。"],
    VERSION_UNSUPPORTED: ["在采集电脑的终端执行检查更新。", "更新完成后重启终端，等待自动确认会话。"],
    READY: ["会话已可执行，无需额外恢复操作。"],
  };
  return [
    "确认正在操作「" + device + "」，不要在其他电脑或共享浏览器中登录。",
    ...(actionSteps[recovery.state] || actionSteps.READY),
    "返回本页点击“刷新状态”，确认状态变为“可执行”。",
  ];
}

const RUN_PROGRESS_LABELS = {
  claimed: "终端已领取，准备执行环境",
  environment_ready: "等待采集插件接入",
  dispatched: "采集插件执行中",
  capturing: "页面数据抓取中",
  reported: "结果已回传",
};

export function collectionRunProgressLabel(progress) {
  return RUN_PROGRESS_LABELS[progress] || "";
}

const RECOVERY_ACTION_LABELS = { reauthenticate: "重新登录", check_terminal: "确认电脑在线", update_terminal: "升级插件", review_access: "检查权限", switch_account: "核对账号", review_route: "检查路径", none: "" };
export function collectionRecoveryActionLabel(action) { return RECOVERY_ACTION_LABELS[action] ?? action ?? ""; }

const ATTENTION_REASON_LABELS = { failed: "采集失败", missed: "超时未执行", login_required: "需登录", needs_login: "需登录", projection_failed: "投影失败" };
export function collectionAttentionReasonLabel(reason) { return ATTENTION_REASON_LABELS[reason] || SESSION_LABELS[reason] || reason || "待处理"; }

const RUN_EVENT_LABELS = { run_queued: "已入队", run_claimed: "已领取", progress_dispatched: "已分派", progress_capturing: "采集中", run_succeeded: "已完成", run_failed: "失败", run_retrying: "重试中", run_missed: "超时", projection_failed: "投影失败", session_ready: "会话就绪", session_needs_login: "会话需登录", session_unbound: "会话解绑", progress_claimed: "已领取", progress_environment_ready: "环境就绪", progress_reported: "已回传", projection_succeeded: "已入库" };
export function collectionRunEventLabel(eventType) { return RUN_EVENT_LABELS[eventType] || eventType || "事件"; }
export function collectionRunEventTone(eventType) {
  if (["run_succeeded", "session_ready", "projection_succeeded"].includes(eventType)) return "success";
  if (["run_failed", "projection_failed", "session_unbound"].includes(eventType)) return "danger";
  if (["run_missed", "run_retrying", "session_needs_login"].includes(eventType)) return "warning";
  return eventType ? "info" : "muted";
}

const DASHBOARD_TARGET_STATES = { succeeded: { label: "已完成", tone: "success" }, failed: { label: "失败", tone: "danger" }, pending: { label: "进行中", tone: "info" }, missing: { label: "未执行", tone: "muted" }, login_required: { label: "需登录", tone: "warning" }, needs_login: { label: "需登录", tone: "warning" }, missed: { label: "超时未执行", tone: "warning" }, needs_upgrade: { label: "需升级", tone: "warning" } };
export function collectionDashboardTargetState(state) { return DASHBOARD_TARGET_STATES[state] || { label: state || "未知", tone: "muted" }; }

export function collectionRunOutcomeLabel(outcome, snapshotState) {
  if (outcome === "completed") return snapshotState === "no_data" ? "平台暂无数据" : "已取得证据";
  if (outcome === "blocked") return "需处理";
  if (outcome === "failed") return ({ target_not_found: "未找到目标", target_kind_mismatch: "目标类型不匹配", target_identity_unconfirmed: "无法确认达人身份", category_scope_mismatch: "类目范围不匹配", parse_failed: "页面解析失败", executor_unavailable: "采集电脑不可用", network_timeout: "页面响应超时", adapter_unclassified_failure: "页面采集异常" })[snapshotState] || "采集失败";
  if (outcome === "retryable") return "重试中";
  return outcome || "—";
}

export function collectionRunOutcomeTone(outcome, snapshotState) {
  if (outcome === "completed") return snapshotState === "no_data" ? "muted" : "success";
  if (outcome === "blocked") return "warning";
  if (outcome === "failed") return "danger";
  if (outcome === "retryable") return "info";
  return "muted";
}

const PROJECTION_STATUS_LABELS = { succeeded: "已入库", failed: "投影失败", skipped_no_data: "空结果跳过", skipped_no_profile: "未生成档案", pending: "待入库", processing: "入库中" };
export function collectionProjectionLabel(status) { return PROJECTION_STATUS_LABELS[status] || status || "—"; }
export function collectionProjectionTone(status) { if (status === "succeeded") return "success"; if (status === "failed") return "danger"; if (["pending", "processing"].includes(status)) return "info"; return "muted"; }

export function collectionRunResultPresentation(run = {}) {
  const errorCode = String(run?.errorCode || "").trim().toUpperCase();
  const errorMessage = String(run?.errorMessage || "").trim();
  const snapshotState = String(run?.snapshotState || "").trim().toLowerCase();
  const message = errorMessage.toLowerCase();
  if (run?.projectionStatus === "skipped_no_profile") return { title: "未生成达人档案", detail: "原始采集证据已保存，但页面没有返回可入库的达人档案。", tone: "muted" };
  if (run?.projectionStatus === "skipped_no_data") return { title: "平台暂无可采集数据", detail: "本次页面没有返回可保存的记录，系统未创建空档案。", tone: "muted" };
  if (run?.projectionStatus === "failed") return { title: "证据已取得，入库未完成", detail: "页面数据已回传，但写入资料库时失败；打开本任务的运行记录后可选择“重试入库”。", tone: "danger" };
  if (["SEARCH_RESULT_EMPTY_UNCONFIRMED", "SEARCH_PAGE_NOT_READY", "PAGE_CONTEXT_NOT_READY"].includes(errorCode)) {
    const retrying = run?.status === "retrying" || run?.outcome === "retryable";
    return {
      title: "搜索结果仍在刷新",
      detail: retrying
        ? "精选联盟尚未返回稳定结果，系统会在当前会话内自动重试；请勿重新绑定会话。"
        : "精选联盟在等待期内仍未返回稳定结果，请稍后重新发起补抓。",
      tone: "info",
    };
  }
  if (["TARGET_IDENTITY_UNCONFIRMED", "TARGET_KIND_MISMATCH"].includes(errorCode) || ["target_identity_unconfirmed", "target_kind_mismatch"].includes(snapshotState)) return { title: "无法确认达人身份", detail: "精选联盟没有回显可确认的抖音号。请补充准确达人名；系统会仅在名称完全一致且唯一时用它辅助确认。", tone: "warning" };
  if (errorCode === "CATEGORY_SCOPE_MISMATCH" || snapshotState === "category_scope_mismatch") return { title: "当前店铺类目范围不匹配", detail: "罗盘没有在当前抖店可用类目范围内找到该企业号；请核对平台类目或更换匹配的抖店会话。", tone: "warning" };
  if (errorCode === "TARGET_NOT_FOUND" || snapshotState === "target_not_found") return { title: "当前榜单未找到目标", detail: "请确认展示名称与当前榜单一致，并等待搜索结果完全刷新后重试。", tone: "warning" };
  if (errorCode === "SEARCH_NOT_SETTLED" || message.includes("搜索结果未刷新")) return { title: "搜索结果尚未加载完成", detail: "页面仍在刷新，系统没有进入详情采集。请等待榜单稳定后重新采集。", tone: "warning" };
  if (message.includes("manifest must request permission") || message.includes("cannot access contents of the page")) return { title: "插件没有当前页面的访问权限", detail: "请重新加载最新版插件，并确认扩展已允许访问当前平台页面后再重试。", tone: "warning" };
  if (message.includes("listener indicated an asynchronous response") || message.includes("message channel closed")) return { title: "插件与页面通信中断", detail: "请重新加载插件并刷新当前页面，然后重新采集。", tone: "warning" };
  if (errorCode === "PARSE_FAILED" || snapshotState === "parse_failed") return { title: "页面数据暂时无法解析", detail: "请刷新目标页面并重新加载插件后重试；若仍失败，请在事件时间线中查看诊断信息。", tone: "danger" };
  if (errorCode === "EXECUTOR_UNAVAILABLE" || snapshotState === "executor_unavailable") return { title: "采集电脑暂时不可用", detail: "请确认采集终端、浏览器和插件仍在线，然后重新采集。", tone: "warning" };
  if (errorCode === "NETWORK_TIMEOUT" || snapshotState === "network_timeout") return { title: "页面响应超时", detail: "请确认网络稳定、页面已加载完成后重新采集。", tone: "warning" };
  if (run?.status === "failed" || run?.outcome === "failed") return { title: "采集未完成", detail: "本次任务没有取得可用结果。请刷新页面和插件后重试。", tone: "danger" };
  return null;
}
