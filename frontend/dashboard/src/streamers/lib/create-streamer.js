import { createStreamerCommandWriter } from "./streamer-command-writer.js";

function creationPayload(input) {
  const name = String(input.name || "").trim();
  const stage = input.stage;
  const startDate = String(input.startDate || "");
  const productIds = [...new Set((input.productIds || []).map(Number))].sort((a, b) => a - b);
  if (!name) throw new Error("请填写主播姓名。");
  if (!["trialing", "part_time", "full_time"].includes(stage)) throw new Error("请明确选择初始合作阶段。");
  const date = new Date(startDate + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== startDate) throw new Error("请填写有效的合作开始日期。");
  if (!productIds.length || productIds.some(id => !Number.isSafeInteger(id) || id <= 0))
    throw new Error("至少选择一个有效归属品。");
  return { name, stage, startDate, productIds, notes: String(input.notes || "") };
}


// Keep the original creation contract and v1 backups; only request recovery is shared.
export function createStreamerWriter(api, options = {}) {
  return createStreamerCommandWriter({
    normalize: creationPayload,
    send: (body, requestOptions) => api.post("/api/schedules/streamers", body, requestOptions),
    readCurrent: async receipt => {
      const { data: streamers } = await api.get("/api/schedules/streamers");
      const streamer = Array.isArray(streamers) && streamers.find(row => row.id === receipt.streamer.id);
      if (!streamer) throw new Error("创建已收到回执，但当前档案未读回；请重试读取，不要重复新增。");
      return { streamer, streamers };
    },
    messages: {
      invalidBackup: "原创建请求备份内容无法核对，请保留备份并人工核查，不能另建请求。",
      differentRequest: "请先核对原请求结果，不能换内容再次创建。",
      invalidReceipt: "创建回执不完整，结果待核对；请使用原请求重试。",
    },
  }, options);
}
