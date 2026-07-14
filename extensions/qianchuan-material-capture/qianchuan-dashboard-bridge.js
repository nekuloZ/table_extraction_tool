(function initQianchuanDashboardBridge(root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
    return;
  }
  root.QianchuanDashboardBridge = factory();
})(typeof globalThis === "object" ? globalThis : self, function createBridge() {
  const NETWORK_ATTRIBUTE = "data-qianchuan-dashboard-network";

  // The product fullscreen view is the only Qianchuan surface that exposes this complete raw set.
  const RAW_METRIC_DEFINITIONS = [
    ["qianchuanNetDealOrders", "净成交订单数", "counter"],
    ["qianchuanNetOrderCost", "净成交订单成本", "currency"],
    ["qianchuanNetPaidAmount", "用户实际支付净成交金额", "currency"],
    ["qianchuanNetRevenueSettlementRate", "净成交金额结算率", "ratio"],
    ["qianchuanNetOrderSettlementRate", "净成交订单结算率", "ratio"],
    ["qianchuanRefundOrders1h", "1小时内退款订单数", "counter"],
    ["qianchuanRefundAmount1h", "1小时内退款金额", "currency"],
    ["qianchuanRefundRate1h", "1小时内退款率", "ratio"],
    ["qianchuanTotalDealOrders", "整体成交订单数", "counter"],
    ["qianchuanGpm", "GPM", "currency"],
    ["qianchuanViewConversionRate", "观看成交转化率", "ratio"],
    ["qianchuanTotalOrderCost", "整体成交订单成本", "currency"],
    ["qianchuanTotalPaidAmount", "用户实际支付金额", "currency"],
    ["qianchuanCouponAmount", "整体成交智能优惠券金额", "currency"],
    ["qianchuanPlatformSubsidy", "电商平台补贴金额", "currency"],
    ["qianchuanPreSaleEstimate", "整体未完结预售订单预估金额", "currency"],
    ["qianchuanLiveRefundAmount", "直播间退款金额", "currency"],
    ["qianchuanLiveRefundRate", "直播间退款率", "ratio"],
    ["qianchuanOnlineViewers", "实时在线人数", "counter"],
    ["qianchuanExposureCount", "直播间整体曝光次数", "counter"],
    ["qianchuanExposureViewRate", "曝光观看率", "ratio"],
    ["qianchuanViewers", "直播间整体观看人数", "counter"],
    ["qianchuanAvgStayDuration", "直播间平均停留时长", "duration"],
    ["qianchuanNewFans", "直播间整体新增粉丝数", "counter"],
    ["qianchuanComments", "直播间评论次数", "counter"],
    ["qianchuanProductExposure", "直播间商品曝光次数", "counter"],
    ["qianchuanProductClicks", "直播间商品点击次数", "counter"],
    ["qianchuanShares", "分享次数", "counter"],
    ["qianchuanShareRate", "分享率", "ratio"],
    ["qianchuanTips", "打赏次数", "counter"],
    ["qianchuanLikesRate", "点赞率", "ratio"],
    ["qianchuanSpend", "整体消耗", "currency"],
    ["qianchuanPaymentRoi", "整体支付ROI", "multiple"],
    ["qianchuanGmv", "整体成交金额", "currency"],
    ["qianchuanNetRevenueRoi", "净成交ROI", "multiple"],
    ["qianchuanNetRevenue", "净成交金额", "currency"],
  ].map(([key, label, kind]) => ({
    key,
    label,
    kind,
    aliases: metricAliases(label),
  }));

  function metricAliases(label) {
    const variants = new Set([label]);
    if (label === "整体支付ROI") variants.add("整体支付 ROI");
    if (label === "净成交ROI") variants.add("净成交 ROI");
    if (/金额|成本|消耗|GPM|客单价/.test(label)) variants.add(`${label}(元)`);
    if (label === "曝光观看率") variants.add("曝光观看率(次数)");
    if (label === "直播间平均停留时长") variants.add("直播间平均停留时长(整场)");
    return [...variants];
  }

  function cleanText(value) {
    return String(value || "").replace(/\u00a0/g, " ").trim();
  }

  function normalizeLabel(value) {
    return cleanText(value).replace(/[\s()（）]/g, "");
  }

  function bodyLines(document) {
    return String(document?.body?.innerText || "")
      .split(/\r?\n/)
      .map(cleanText)
      .filter(Boolean);
  }

  function parseDuration(value) {
    const compact = cleanText(value).replace(/\s/g, "");
    const hour = Number(compact.match(/(\d+)\s*小时/)?.[1] || 0);
    const minute = Number(compact.match(/(\d+)\s*分/)?.[1] || 0);
    const second = Number(compact.match(/(\d+)\s*秒/)?.[1] || 0);
    const total = hour * 3600 + minute * 60 + second;
    return total > 0 || /^0(?:分|秒)/.test(compact) ? total : null;
  }

  function parseValue(value, kind = "counter") {
    const raw = cleanText(value);
    if (!raw || raw === "-" || raw === "--" || raw === "暂无数据") return null;
    if (kind === "duration") return parseDuration(raw);
    const compact = raw.replace(/\s/g, "").replace(/[¥￥$]/g, "");
    const match = compact.match(/-?\d[\d,]*(?:\.\d+)?/);
    if (!match) return null;
    const token = match[0];
    let number = Number(token.replace(/,/g, ""));
    if (!Number.isFinite(number)) return null;
    // A comma-formatted 13,632 is already a full amount; only abbreviated values expand.
    if (/万/.test(compact) && !token.includes(",") && (token.includes(".") || Math.abs(number) < 1000)) {
      number *= 10000;
    }
    if (/亿/.test(compact)) number *= 100000000;
    if (kind === "ratio" && /%/.test(compact)) number /= 100;
    return number;
  }

  function exactLabelIndex(lines, definition) {
    const labels = definition.aliases.map(normalizeLabel);
    return lines.findIndex((line) => labels.includes(normalizeLabel(line)));
  }

  function inlineValue(line, definition) {
    const normalized = normalizeLabel(line);
    const label = definition.aliases
      .map(normalizeLabel)
      .find((item) => normalized.startsWith(item));
    if (!label || normalized === label) return null;
    const raw = cleanText(line).slice(cleanText(line).indexOf(definition.label) + definition.label.length);
    const value = parseValue(raw, definition.kind);
    return value === null ? null : { value, raw, sourceLabel: definition.label, kind: definition.kind };
  }

  function readMetric(lines, definition) {
    const index = exactLabelIndex(lines, definition);
    if (index >= 0) {
      for (const candidate of lines.slice(index + 1, index + 3)) {
        const value = parseValue(candidate, definition.kind);
        if (value !== null) {
          return { value, raw: candidate, sourceLabel: definition.label, kind: definition.kind };
        }
      }
    }
    for (const line of lines) {
      const value = inlineValue(line, definition);
      if (value) return value;
    }
    return null;
  }

  function parseContext(pageUrl) {
    let url;
    try {
      url = new URL(pageUrl || "", "https://qianchuan.jinritemai.com");
    } catch {
      url = null;
    }
    return {
      liveRoomId: url?.searchParams.get("live_room_id") || "",
      anchorId: url?.searchParams.get("anchorId") || "",
      advertiserId: url?.searchParams.get("aavid") || "",
      pageUrl: pageUrl || "",
    };
  }

  function readStartedAt(lines) {
    const pattern = /\d{4}[/-]\d{2}[/-]\d{2}\s+\d{2}:\d{2}(?::\d{2})?/;
    const line = lines.find((value) => /开播时间/.test(value));
    return line?.match(pattern)?.[0] || "";
  }

  function readSessionStatus(document) {
    const emptyText = cleanText(
      document?.querySelector?.(".live-module .empty-content .empty-text")?.textContent
    );
    if (emptyText === "主播暂不在播") {
      return {
        status: "not_live_observed",
        statusEvidence: { source: "live_comment_empty", text: emptyText },
      };
    }
    return { status: "unknown" };
  }

  function readNetworkEvidence(document) {
    const raw = document?.documentElement?.getAttribute?.(NETWORK_ATTRIBUTE);
    if (!raw) return { availability: "not_captured" };
    try {
      const value = JSON.parse(raw);
      return value?.source === "qianchuan-dashboard-network-bridge"
        ? value
        : { availability: "invalid" };
    } catch {
      return { availability: "invalid" };
    }
  }

  function stableMetrics(metrics) {
    return Object.keys(metrics)
      .sort()
      .map((key) => [key, metrics[key]?.value])
      .join("|");
  }

  function fingerprint(value) {
    let hash = 2166136261;
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return `qcd-${(hash >>> 0).toString(16)}`;
  }

  function readQianchuanDashboardSnapshot(document, { pageUrl = "", capturedAt = new Date().toISOString() } = {}) {
    const lines = bodyLines(document);
    const metrics = {};
    const missing = [];
    for (const definition of RAW_METRIC_DEFINITIONS) {
      const metric = readMetric(lines, definition);
      if (metric) metrics[definition.key] = metric;
      else missing.push(definition.key);
    }
    const context = parseContext(pageUrl);
    return {
      source: "qianchuan_dashboard",
      capturedAt,
      context,
      page: { title: cleanText(document?.title), url: pageUrl },
      session: { liveStartTime: readStartedAt(lines), ...readSessionStatus(document) },
      metrics,
      network: readNetworkEvidence(document),
      completeness: {
        requiredPresent: RAW_METRIC_DEFINITIONS.length - missing.length,
        requiredTotal: RAW_METRIC_DEFINITIONS.length,
        missing,
        readyForStructuredImport: missing.length === 0,
      },
      contentFingerprint: fingerprint([
        context.liveRoomId,
        context.advertiserId,
        stableMetrics(metrics),
      ].join("|")),
    };
  }

  function shouldPublishQianchuanDashboardSnapshot(previous, next) {
    return [
      previous?.contentFingerprint,
      previous?.network?.totalTrend?.receivedAt,
      previous?.network?.actionLog?.receivedAt,
    ].join("|") !== [
      next?.contentFingerprint,
      next?.network?.totalTrend?.receivedAt,
      next?.network?.actionLog?.receivedAt,
    ].join("|");
  }

  return {
    NETWORK_ATTRIBUTE,
    RAW_METRIC_DEFINITIONS,
    parseValue,
    readQianchuanDashboardSnapshot,
    shouldPublishQianchuanDashboardSnapshot,
  };
});
