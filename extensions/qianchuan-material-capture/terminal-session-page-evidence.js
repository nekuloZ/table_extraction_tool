(function exposeTerminalSessionPageEvidence(root, factory) {
  const api = factory();
  root.TerminalSessionPageEvidence = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis === "object" ? globalThis : this, function createTerminalSessionPageEvidence() {
  function classify(pageState = {}) {
    if (!pageState || typeof pageState !== "object") return { evidence: "unknown", reason: "missing_page_state" };
    if (pageState.isLoginPage === true) return { evidence: "login_page", reason: "login_page" };
    if (pageState.isAccessDenied === true) return { evidence: "unknown", reason: "access_restricted" };
    if (pageState.isWorkbenchMismatch === true) return { evidence: "unknown", reason: "workbench_mismatch" };
    if (pageState.isBuyinPage === true || pageState.isCompassCompetitorRankPage === true) {
      return { evidence: "ready_page", reason: "platform_page" };
    }
    return { evidence: "unknown", reason: "unsupported_page" };
  }

  return { classify };
});
