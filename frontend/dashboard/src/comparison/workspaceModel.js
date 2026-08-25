export const CHAIN_SELECTION_LIMIT = 4;

export function minuteLabel(value) {
  if (!Number.isFinite(value)) return "--:--";
  const normalized = ((value % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(normalized % 60).padStart(2, "0")}`;
}

export function timeRange(startMinute, endMinute) {
  const suffix = Number(endMinute) >= 1440 ? " 次日" : "";
  return `${minuteLabel(startMinute)}–${minuteLabel(endMinute)}${suffix}`;
}

export function displayDate(date) {
  const [, , month, day] = String(date || "").match(/^(\d{4})-(\d{2})-(\d{2})$/) || [];
  return month && day ? `${month}/${day}` : date || "日期未确认";
}

export function displayDateWithWeekday(value) {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return displayDate(value);
  return `${displayDate(value)} 周${["日", "一", "二", "三", "四", "五", "六"][date.getDay()]}`;
}

export function hostSequence(chain = {}) {
  const names = (chain.hostSessions || [])
    .map((session) => String(session.hostName || "").trim())
    .filter(Boolean);
  return names.length ? names.join(" → ") : "主播未确认";
}

export function selectionLabel(chain = {}) {
  return `${chain.accountName || "账号未确认"} · ${displayDate(chain.businessDate)} · ${timeRange(chain.startMinute, chain.endMinute)}`;
}

export function coverageLabel(coverage = {}) {
  const labels = [
    ["included", "已纳入"],
    ["pending", "待补录"],
    ["needs_review", "待核对"],
    ["missing_source", "缺少来源"],
  ];
  return labels
    .filter(([key]) => Number(coverage[key]) > 0)
    .map(([key, label]) => `${label} ${coverage[key]}`)
    .join(" · ");
}

export function flattenComparisonChains(data) {
  return (data?.accounts || []).flatMap((account) => (
    (account.dates || []).flatMap((date) => (
      (date.chains || []).map((chain) => ({
        ...chain,
        accountId: account.accountId ?? chain.accountId ?? null,
        accountName: account.accountName || chain.accountName || "账号未确认",
        roomName: account.roomName || chain.roomName || "直播间未确认",
        businessDate: date.businessDate || chain.businessDate || "",
      }))
    ))
  ));
}

export function selectedChainsById(chains, selectedChainIds) {
  const byId = new Map((chains || []).map((chain) => [chain.chainId, chain]));
  return (selectedChainIds || []).map((chainId) => byId.get(chainId)).filter(Boolean);
}

export function resolveEffectiveChainSelection(chains, selectedChainIds, focusChainId) {
  const selectedChains = selectedChainsById(chains, selectedChainIds);
  const normalizedIds = selectedChains.map((chain) => chain.chainId);
  const focusChainIdIsValid = normalizedIds.includes(focusChainId);
  const resolvedFocusChainId = focusChainIdIsValid
    ? focusChainId
    : normalizedIds.at(-1) || "";

  return {
    selectedChainIds: normalizedIds,
    selectedChains,
    focusChainId: resolvedFocusChainId,
    focusedChain: selectedChains.find((chain) => chain.chainId === resolvedFocusChainId) || null,
  };
}

export function transitionChainSelection(state = {}, chainId, limit = CHAIN_SELECTION_LIMIT) {
  const selectedChainIds = Array.isArray(state.selectedChainIds)
    ? state.selectedChainIds.filter(Boolean)
    : [];
  const focusChainId = typeof state.focusChainId === "string" ? state.focusChainId : "";

  if (selectedChainIds.includes(chainId)) {
    const nextIds = selectedChainIds.filter((id) => id !== chainId);
    return {
      selectedChainIds: nextIds,
      focusChainId: focusChainId === chainId ? nextIds.at(-1) || "" : focusChainId,
      notice: "",
    };
  }

  if (selectedChainIds.length >= limit) {
    return {
      selectedChainIds,
      focusChainId,
      notice: `一次最多对比 ${limit} 条直播链。`,
    };
  }

  return {
    selectedChainIds: [...selectedChainIds, chainId],
    focusChainId: chainId,
    notice: "",
  };
}

export function resolveChainViewMode(mode, dateCount) {
  if (mode === "timeline" || mode === "matrix") return mode;
  return Number(dateCount) <= 3 ? "timeline" : "matrix";
}

export function createAuditContext({ source, chainId, sourceSheetId, requestId } = {}) {
  return {
    source: source || "",
    chainId: chainId || "",
    sourceSheetId: Number.isInteger(sourceSheetId) ? sourceSheetId : null,
    requestId: Number.isInteger(requestId) ? requestId : 0,
  };
}

export function isCurrentAuditContext(activeContext, responseContext) {
  return Boolean(activeContext && responseContext)
    && activeContext.source === responseContext.source
    && activeContext.chainId === responseContext.chainId
    && activeContext.sourceSheetId === responseContext.sourceSheetId
    && activeContext.requestId === responseContext.requestId;
}

export function resolveAuditResult(activeContext, responseContext, nextAudit) {
  return isCurrentAuditContext(activeContext, responseContext) ? nextAudit : null;
}
