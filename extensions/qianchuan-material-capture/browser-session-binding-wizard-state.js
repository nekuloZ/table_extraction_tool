(function initBrowserSessionBindingWizardState(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.BrowserSessionBindingWizardState = api;
})(typeof globalThis === "object" ? globalThis : self, function createBindingWizardStateApi() {
  const BINDING_WIZARD_STATES = Object.freeze([
    "reserved",
    "pairing_pending",
    "pairing_expired",
    "claiming",
    "claim_failed",
    "bound_pending_page",
    "ready",
  ]);
  const POLLING_STATES = new Set([
    "pairing_pending",
    "claiming",
    "claim_failed",
    "bound_pending_page",
  ]);
  const PRIMARY_ACTIONS = Object.freeze({
    reserved: "start_pairing",
    pairing_pending: "check_status",
    pairing_expired: "retry_pairing",
    claiming: "check_status",
    claim_failed: "retry_claim",
    bound_pending_page: "open_session",
    ready: "open_session",
  });
  const ERROR_CODE_ALIASES = Object.freeze({
    browser_session_agent_not_installed: "native_agent_unavailable",
    browser_session_agent_outdated: "native_agent_unavailable",
    browser_session_agent_unavailable: "native_agent_unavailable",
    browser_session_agent_request_failed: "native_agent_unavailable",
    connection_already_bound: "connection_conflict",
    connection_reserved_by_another_device: "connection_conflict",
    compass_session_limit: "connection_conflict",
    shop_session_exclusive: "connection_conflict",
    pairing_expired: "pairing_expired",
    pairing_invalid: "pairing_expired",
    extension_not_detected: "extension_not_detected",
    page_not_connected: "page_not_connected",
    device_pending: "device_not_authorized",
    device_not_authorized: "device_not_authorized",
  });

  function normalizeText(value) {
    return String(value || "").trim();
  }

  function timestamp(value) {
    const parsed = Date.parse(normalizeText(value));
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function normalizeBindingWizardErrorCode(error) {
    const code = normalizeText(error?.errorCode || error?.code);
    if (ERROR_CODE_ALIASES[code]) return ERROR_CODE_ALIASES[code];
    const message = normalizeText(error?.message || error?.errorMessage || error).toLowerCase();
    if (!message) return "";
    if (/network|fetch|timeout|timed out|网络|超时/.test(message)) return "claim_network_failed";
    if (/配对码.*过期|pairing.*expired/.test(message)) return "pairing_expired";
    if (/另一台|已绑定|冲突|conflict/.test(message)) return "connection_conflict";
    if (/授权|authorize/.test(message)) return "device_not_authorized";
    if (/代理|native|host/.test(message)) return "native_agent_unavailable";
    return "claim_failed";
  }

  function isPairingExpired(pairing, now) {
    if (normalizeText(pairing?.status) === "expired") return true;
    const expiresAt = timestamp(pairing?.expiresAt);
    return Boolean(expiresAt && expiresAt <= now);
  }

  function deriveBindingWizardState(facts = {}, { now = Date.now() } = {}) {
    const connection = facts.connection && typeof facts.connection === "object" ? facts.connection : {};
    const intent = facts.bindingIntent && typeof facts.bindingIntent === "object" ? facts.bindingIntent : {};
    const pairing = facts.pairing && typeof facts.pairing === "object" ? facts.pairing : {};
    const connectionBound = normalizeText(connection.bindingStatus) === "bound" || Boolean(connection.containerId);
    const pageUrl = normalizeText(connection.pageUrl || intent.pageUrl);
    let state = "reserved";

    if (connectionBound && pageUrl) state = "ready";
    else if (connectionBound || normalizeText(intent.status) === "claimed") state = "bound_pending_page";
    else if (normalizeText(intent.status) === "claim_failed") state = "claim_failed";
    else if (normalizeText(intent.status) === "claiming") state = "claiming";
    else if (isPairingExpired(pairing, now)) state = "pairing_expired";
    else if (["pending", "verified"].includes(normalizeText(pairing.status))) state = "pairing_pending";

    const createdAt = timestamp(pairing.createdAt);
    const showExtensionHelp = state === "pairing_pending" && Boolean(createdAt && now - createdAt >= 30_000);
    const errorCode = state === "claim_failed"
      ? normalizeBindingWizardErrorCode(intent)
      : state === "pairing_expired"
      ? "pairing_expired"
      : "";
    return {
      state,
      primaryAction: PRIMARY_ACTIONS[state],
      shouldPoll: POLLING_STATES.has(state),
      showExtensionHelp,
      errorCode,
      pageUrl,
    };
  }

  function shouldPollBindingWizard(state) {
    return POLLING_STATES.has(normalizeText(state));
  }

  return {
    BINDING_WIZARD_STATES,
    deriveBindingWizardState,
    normalizeBindingWizardErrorCode,
    shouldPollBindingWizard,
  };
});
