import { StatusPill } from "@/components/StatusPill";

const DEFAULT_LABELS = {
  pending: "等待插件输入",
  processing: "识别中",
  failed: "识别失败",
  waiting_predecessor: "等待前序",
  needs_review: "待确认",
  completed: "已完成",
  not_started: "未开播",
};

export function sheetStatusPresentation(status, statusMeta = {}) {
  const meta = statusMeta[status] || statusMeta.pending || {};
  return {
    tone: meta.tone || "muted",
    label: DEFAULT_LABELS[status] || meta.label || "待处理",
  };
}

export function SheetStatusPresentation({ status, statusMeta }) {
  const presentation = sheetStatusPresentation(status, statusMeta);
  return <StatusPill tone={presentation.tone}>{presentation.label}</StatusPill>;
}
