import { api } from "@/api";

const REVIEW_ENDPOINTS = {
  live: "/api/live-data-sheets",
  qianchuan: "/api/qianchuan-data-sheets",
};

/**
 * 审计证据仍由各自的数据单模块持有。对比页只在用户展开来源数据单时按需读取，
 * 不缓存、不混用来源，也不在浏览器重算指标。
 */
export function fetchComparisonSheetReview(source, sourceSheetId) {
  const endpoint = REVIEW_ENDPOINTS[source];
  const sheetId = Number(sourceSheetId);
  if (!endpoint || !Number.isInteger(sheetId) || sheetId <= 0) {
    throw new Error("来源数据单审计参数无效");
  }
  return api.get(`${endpoint}/${encodeURIComponent(sheetId)}/review`);
}
