const DEFAULT_REMOTE_PENDING_TEXT = "检测到其他人的更新，当前输入不会被覆盖。";

function item(key, tone, title, detail, actionLabel, onAction, count = 1) {
  return { key, tone, title, detail, actionLabel, onAction, count };
}

export function buildWorkbenchNotices({
  activeRemotePending = false,
  remotePendingText,
  onApplyPending,
  dictionaryError,
  onRefreshDictionaries,
  unresolvedPluginInputs,
  unresolvedTitle,
  onToggleUnresolved,
  activeError,
  hasLoadedCurrentScope,
  onRefresh,
  feedback,
  isWeekView = false,
  dayIssues = [],
  onOpenScheduleIssues,
} = {}) {
  const actionItems = [];
  if (activeRemotePending) {
    actionItems.push(item(
      "remote_pending",
      "warning",
      "有更新待同步",
      remotePendingText || DEFAULT_REMOTE_PENDING_TEXT,
      "立即同步",
      onApplyPending
    ));
  }
  if (dictionaryError) {
    actionItems.push(item(
      "dictionary_error",
      "warning",
      "直播间和主播字典读取失败",
      `${dictionaryError}，已保留上一次成功读取的选项。`,
      "重试字典",
      onRefreshDictionaries
    ));
  }
  const unresolvedCount = isWeekView ? 0 : (unresolvedPluginInputs?.inputs || []).length;
  if (unresolvedCount) {
    actionItems.push(item(
      "unresolved_plugin_inputs",
      "warning",
      `${unresolvedTitle || "数据单"}有待归属插件输入`,
      `${unresolvedCount} 条输入需要指定数据单后才能进入审核。`,
      "查看待归属输入",
      onToggleUnresolved,
      unresolvedCount
    ));
  }
  const scheduleIssueCount = isWeekView ? 0 : dayIssues.length;
  if (scheduleIssueCount) {
    const firstIssue = dayIssues[0];
    actionItems.push(item(
      "schedule_sheet_issues",
      "warning",
      `${scheduleIssueCount} 条排班尚未生成数据单`,
      firstIssue?.message || "请检查排班是否已生成对应直播数据单。",
      "前往排班",
      onOpenScheduleIssues,
      scheduleIssueCount
    ));
  }
  if (activeError && hasLoadedCurrentScope) {
    actionItems.push(item(
      "scope_load_error",
      "error",
      "数据读取失败",
      activeError,
      "重新读取",
      onRefresh
    ));
  }

  const notificationCount = actionItems.reduce((sum, value) => sum + value.count, 0);
  if (!feedback?.message) return { actionItems, notificationCount, toast: null };

  const tone = feedback.mode === "error" ? "error" : feedback.mode === "success" ? "success" : "info";
  return {
    actionItems,
    notificationCount,
    toast: {
      tone,
      message: feedback.message,
      timeoutMs: tone === "error" ? 5000 : 3500,
    },
  };
}
