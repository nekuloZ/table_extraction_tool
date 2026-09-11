const reasons = {
  already_started: "已开播或已有采集数据，不同步", already_synced: "已同步，不重复写入",
  running: "正在处理，请稍后重新检查", unknown: "结果待核查，请勿重复提交",
  eligible: "可纳入同步（尚未写入）", not_activated: "同步尚未启用", historical: "历史排班，不同步",
  cancelled: "已取消，不同步", provenance_review: "导入排班，待核查来源",
  SYNC_TARGET_UNRESOLVED: "请配置该品、月份和直播间的目标表",
  SYNC_PRODUCT_UNRESOLVED: "请配置该账号的经营品生效日期段",
  SYNC_SCHEDULE_MISSING: "排班不存在或账号身份不可用",
  SYNC_TEXT_REQUIRED: "账号名或主播信息未填写", PRODUCT_PERIOD_OVERLAP: "经营品日期段重叠",
};
export function sheetSyncPreviewRows(items, entries) {
  const byId = new Map(entries.map(entry => [Number(entry.id), entry]));
  return items.map(item => {
    const entry = byId.get(item.scheduleId) || {}, draft = item.draft, values = draft?.values;
    return { id: item.scheduleId, date: values?.date || entry.scheduleDate || "—",
      account: values?.accountName || entry.accountName || "—", time: values?.timeRange || "—",
      host: values?.hostName || entry.hostNameSnapshot || entry.hostNames?.join("、") || "—",
      target: draft ? `${draft.target.spreadsheetToken} / ${draft.target.sheetId}` : "未确定",
      region: draft ? (draft.target.region === "right" ? "右区 · I/J/L/M" : "左区 · A/B/D/E") : "—",
      status: reasons[item.reason || item.eligibility] || "信息异常，请核查后重试" };
  });
}
export function sheetSyncDayItems(items, date) {
  return items.filter(item => item.draft?.values?.date === date && item.eligibility === "eligible" && item.fingerprint && item.operationId)
    .sort((a, b) => String(a.draft.scheduledStartAt || a.draft.values.timeRange).localeCompare(String(b.draft.scheduledStartAt || b.draft.values.timeRange)) || a.scheduleId - b.scheduleId);
}
