const QIANCHUAN_HOST = "qianchuan.jinritemai.com";
const QIANCHUAN_PLAN_PATH = "/uni-prom/detail";

function qianchuanPlanError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function requiredText(value, label) {
  const text = String(value || "").trim();
  if (!text) throw qianchuanPlanError(`请填写${label}`);
  return text;
}

function normalizeQianchuanPlanUrl(value) {
  const text = requiredText(value, "千川计划链接");
  let url;
  try {
    url = new URL(text);
  } catch {
    throw qianchuanPlanError("千川计划链接格式不正确");
  }

  const pathname = url.pathname.replace(/\/+$/, "") || "/";
  if (
    url.protocol !== "https:" ||
    url.hostname !== QIANCHUAN_HOST ||
    pathname !== QIANCHUAN_PLAN_PATH
  ) {
    throw qianchuanPlanError(
      "请粘贴巨量千川计划详情页链接（qianchuan.jinritemai.com/uni-prom/detail）"
    );
  }

  const advertiserId = String(url.searchParams.get("aavid") || "").trim();
  if (!advertiserId) {
    throw qianchuanPlanError("千川计划链接缺少 aavid（广告账户 ID）");
  }

  const adId = String(url.searchParams.get("adId") || "").trim();
  if (!adId) throw qianchuanPlanError("千川计划链接缺少 adId");

  const canonicalUrl = new URL(
    `https://${QIANCHUAN_HOST}${QIANCHUAN_PLAN_PATH}`
  );
  canonicalUrl.searchParams.set("aavid", advertiserId);
  canonicalUrl.searchParams.set("adId", adId);
  return {
    advertiserId,
    adId,
    canonicalUrl: canonicalUrl.toString(),
  };
}

function normalizeQianchuanPlanInput(input = {}) {
  const link = normalizeQianchuanPlanUrl(input.planUrl || input.canonicalUrl);
  return {
    planName: requiredText(input.planName, "计划名称"),
    roomName: requiredText(input.roomName, "直播间"),
    accountName: requiredText(input.accountName, "直播账号"),
    qianchuanAccountName: String(input.qianchuanAccountName || "").trim(),
    ...link,
  };
}

function normalizeQianchuanPlanId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1) {
    throw qianchuanPlanError("计划登记 ID 无效");
  }
  return id;
}

function serializeQianchuanPlan(row) {
  return {
    id: Number(row.id),
    planName: String(row.plan_name || ""),
    roomName: String(row.room_name || ""),
    accountName: String(row.account_name || ""),
    qianchuanAccountName: String(row.qianchuan_account_name || ""),
    adId: String(row.ad_id || ""),
    canonicalUrl: String(row.canonical_url || ""),
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
}

module.exports = {
  QIANCHUAN_HOST,
  QIANCHUAN_PLAN_PATH,
  normalizeQianchuanPlanId,
  normalizeQianchuanPlanInput,
  normalizeQianchuanPlanUrl,
  qianchuanPlanError,
  serializeQianchuanPlan,
};
