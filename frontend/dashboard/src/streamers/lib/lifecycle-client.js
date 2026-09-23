import { createStreamerCommandWriter } from "./streamer-command-writer.js";

const positive = (value, label) => {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error(label + "无效，请重新读取档案。");
  return id;
};
const date = value => {
  const parsed = new Date(String(value) + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "") || String(value).startsWith("0000") || !Number.isFinite(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== value) throw new Error("请填写有效的合作日期。");
  return value;
};
const uuid = value => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value || "");

export { positive as lifecycleId, date as lifecycleDate };

// Transport patches contain only explicit changes, never full period snapshots.
function historyChanges(input) {
  const patch = (value, isStage) => {
    if (!value || typeof value !== "object" || Array.isArray(value) || !Object.keys(value).length)
      throw new Error("历史更正必须包含明确修改字段。");
    const allowed = ["startDate", "endDate", "state", "legacyUnverified", isStage ? "stage" : "endType"];
    return Object.fromEntries(Object.keys(value).sort().map(key => {
      if (!allowed.includes(key)) throw new Error("历史更正包含不允许修改的字段：" + key);
      const current = value[key];
      if (key === "startDate") return [key, date(current)];
      if (key === "endDate") return [key, current === null ? null : date(current)];
      const choices = { state: ["open", "closed"], legacyUnverified: [false],
        stage: ["trialing", "part_time", "full_time"], endType: [null, "trial_abandoned", "cooperation_ended"] };
      if (!choices[key].includes(current)) throw new Error("历史更正字段值无效：" + key);
      return [key, current];
    }));
  };
  const cooperationChanges = input.cooperationChanges === undefined ? undefined : patch(input.cooperationChanges, false);
  if (input.stageChanges !== undefined && !Array.isArray(input.stageChanges)) throw new Error("阶段更正格式无效。");
  const stageChanges = (input.stageChanges || []).map(row => {
    if (!row || typeof row !== "object" || Array.isArray(row) ||
        Object.keys(row).some(key => !["stagePeriodId", "changes"].includes(key))) throw new Error("阶段更正目标无效。");
    return { stagePeriodId: positive(row.stagePeriodId, "阶段段"), changes: patch(row.changes, true) };
  }).sort((a, b) => a.stagePeriodId - b.stagePeriodId);
  if ((!cooperationChanges && !stageChanges.length) ||
      new Set(stageChanges.map(row => row.stagePeriodId)).size !== stageChanges.length)
    throw new Error("请提供实际修改，且不要重复指定同一阶段。");
  // The server rejects an explicit empty parent patch. Omission is stable across retries.
  return { cooperationId: positive(input.cooperationId, "合作段"),
    ...(cooperationChanges ? { cooperationChanges } : {}), stageChanges };
}

export function lifecyclePayload(input) {
  const common = { streamerId: positive(input.streamerId, "主播标识"), action: input.action,
    expectedRevision: positive(input.expectedRevision, "档案版本"), reason: String(input.reason || "").trim() };
  if (!common.reason) throw new Error("请填写本次操作原因。");
  if (input.action === "correct_history") return { ...common, ...historyChanges(input) };
  if (input.action === "end_cooperation") {
    if (!["cooperation_ended", "trial_abandoned"].includes(input.endType)) throw new Error("请选择结束类型。");
    return { ...common, cooperationId: positive(input.cooperationId, "合作段"), endDate: date(input.endDate), endType: input.endType };
  }
  if (input.action === "change_stage") {
    if (!["trialing", "part_time", "full_time"].includes(input.stage)) throw new Error("请明确选择新合作阶段。");
    return { ...common, cooperationId: positive(input.cooperationId, "合作段"), stage: input.stage, effectiveDate: date(input.effectiveDate) };
  }
  if (input.action === "resume_cooperation") {
    if (!["trialing", "part_time", "full_time"].includes(input.stage)) throw new Error("请明确选择再次合作阶段。");
    const productIds = [...new Set((input.productIds || []).map(Number))].sort((a, b) => a - b);
    if (!productIds.length || productIds.some(id => !Number.isSafeInteger(id) || id <= 0)) throw new Error("至少选择一个有效归属品。");
    return { ...common, stage: input.stage, startDate: date(input.startDate), productIds };
  }
  if (input.action === "undo_archive") {
    if (!uuid(input.targetOperationId)) throw new Error("最近归档记录无效，请核对合作历程。");
    return { ...common, targetOperationId: input.targetOperationId };
  }
  throw new Error("本入口不支持此生命周期操作。");
}

// Only use explicit, verified current periods; never derive dates from profile labels.
export function stageChangeContext(detail) {
  const parents = detail.cooperationPeriods.filter(row => row.id === detail.currentCooperationId && row.state === "open");
  const stages = detail.stagePeriods.filter(row => row.cooperationId === detail.currentCooperationId && row.state === "open");
  const parent = parents[0], current = stages[0], id = Number(detail.streamer.id);
  if (!detail.streamer.isActive || parents.length !== 1 || stages.length !== 1 ||
      Number(parent.streamerId) !== id || Number(current.streamerId) !== id ||
      parent.legacyUnverified || current.legacyUnverified ||
      !["trialing", "part_time", "full_time"].includes(current.stage))
    throw new Error("当前合作历程不完整或尚未核对，不能推断阶段日期；请先核对合作历程。");
  try { date(parent.startDate); date(current.startDate); }
  catch { throw new Error("当前合作历程缺少有效日期，请先核对合作历程。"); }
  return { cooperationId: positive(parent.id, "合作段"), stage: current.stage, startDate: current.startDate };
}

export function stageChangeError(input, context) {
  if (!context) return "请重新读取当前合作历程。";
  if (!input.stage) return "请选择新合作阶段。";
  if (input.stage === context.stage) return "请选择与当前阶段不同的新阶段。";
  try { date(input.effectiveDate); } catch { return "请填写有效的阶段生效日期。"; }
  if (input.effectiveDate <= context.startDate)
    return "生效日期须晚于当前阶段开始日；同日录错或更早日期请走历史更正，不新增重叠阶段。";
  return "";
}

export async function readLifecycleDetail(api, id) {
  const target = positive(id, "主播标识");
  const { data } = await api.get("/api/schedules/streamers/" + target);
  if (Number(data?.streamer?.id) !== target || !Number.isSafeInteger(data?.streamer?.revision) ||
      !["cooperationPeriods", "stagePeriods", "historyIssues", "lifecycleOperations"].every(key => Array.isArray(data?.[key])))
    throw new Error("合作历程读取结果不完整，请重试；不能推断为空历史。");
  return data;
}

export async function previewLifecycleEnd(api, input) {
  const command = lifecyclePayload(input);
  if (command.action !== "end_cooperation") throw new Error("只有结束合作需要归档预览。");
  const query = new URLSearchParams({ cooperationId: command.cooperationId, endDate: command.endDate });
  const { data } = await api.get("/api/schedules/streamers/" + command.streamerId + "/archive-preview?" + query);
  if (Number(data?.cooperationId) !== command.cooperationId || data?.endDate !== command.endDate ||
      Number(data?.revision) !== command.expectedRevision ||
      !["conflicts", "historyIssues", "affectedEntries"].every(key => Array.isArray(data?.[key])))
    throw new Error("预览范围或版本已变化，请取消本次操作并重新读取档案。");
  return data;
}

export function createLifecycleWriter(api, options = {}) {
  return createStreamerCommandWriter({
    normalize: lifecyclePayload,
    send: ({ streamerId, ...body }, requestOptions) => api.post("/api/schedules/streamers/" + streamerId + "/lifecycle", body, requestOptions),
    receiptMatches: (receipt, body) => receipt.streamer.id === body.streamerId,
    readCurrent: async (receipt, body) => {
      const detail = await readLifecycleDetail(api, body.streamerId);
      return { streamer: detail.streamer, detail };
    },
    messages: {
      invalidBackup: "原生命周期请求备份无法核对，请保留备份并人工核查。",
      differentRequest: "请先核对原生命周期请求，不能更换主播或操作内容。",
      invalidReceipt: "生命周期回执不完整或目标不一致；请使用原请求重试。",
    },
  }, options);
}
