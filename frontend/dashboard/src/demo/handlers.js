import {streamerDetailDemo,streamerWorkloadDemo} from "./fixtures/streamerWorkload";
import {
  ROOMS,
  STREAMERS,
  OPERATORS,
  getToday,
  addRoom,
  updateRoom,
  removeRoom,
  getLiveAccounts,
  addLiveAccount,
  confirmLiveAccount,
  renameLiveAccount,
  mergeLiveAccount,
  getSendConfigs,
  addSendConfig,
  updateSendConfig,
  addStreamer,
  updateStreamer,
  removeStreamer,
} from "./fixtures/common";
import {
  getScheduleEntries,
  getControlShiftReports,
  setScheduleEntries,
  addScheduleEntry,
  updateScheduleEntry,
  deleteScheduleEntry,
} from "./fixtures/schedule";
import {
  getLiveDataSheets,
  findLiveDataSheet,
  updateLiveDataSheet,
} from "./fixtures/liveDataSheets";
import {
  getQianchuanDataSheets,
  findQianchuanDataSheet,
  updateQianchuanDataSheet,
} from "./fixtures/qianchuanDataSheets";
import { getMaterialsAnalysis } from "./fixtures/qianchuanMaterials";
import {
  addQianchuanPlan,
  getQianchuanPlans,
  removeQianchuanPlan,
  updateQianchuanPlan,
} from "./fixtures/qianchuanPlans";
import {buildDemoStreamerPerformance} from "./fixtures/streamerPerformance";
import {
  DEMO_OPERATING_PRODUCTS,
  buildDemoProductChains,
  buildDemoProductStreamerAvailability,
  buildDemoProductStreamerOverview,
} from "./fixtures/productComparison";
import {
  getCompetitorProfiles,
  getCompetitorSessions,
  removeCompetitorProfile,
  clearCompetitors,
  updateCompetitorProfileNote,
} from "./fixtures/competitors";
import {
  buildCaptureRuns,
  buildCaptureExecutors,
  buildCaptureTasks,
} from "./fixtures/capture";
import {
  getBrowserSessionConnections,
  getBrowserSessionMigrationCandidates,
  getBrowserSessionDevices,
  migrateBrowserSessionConnection,
  updateBrowserSessionDevice,
} from "./fixtures/browserSessions";
import { shanghaiBusinessDate } from "../competitors/collection/collectionModel";

function parseUrl(path) {
  const url = new URL(path, "http://localhost");
  return { pathname: url.pathname, searchParams: url.searchParams };
}

function ok(data) {
  return { data };
}

function notFound(message = "Not found") {
  const err = new Error(message);
  err.status = 404;
  return err;
}

function badRequest(message = "Bad request") {
  const err = new Error(message);
  err.status = 400;
  return err;
}

const DEMO_REVIEW_CANDIDATES = new Map();
let demoOcrPreviewId = 90_000;

const DEMO_METRIC_LABELS = {
  onlineViewers: "下播/接播前在线人数",
  cumulativeViewers: "累计观看人数",
  exposureCount: "曝光次数",
  dealPeople: "成交人数",
  dealItems: "成交件数",
  liveRevenue: "GMV（成交金额）",
  refundAmount: "退款金额",
  netRevenue: "净成交金额",
  revenuePerThousandViews: "千次观看成交金额",
  viewConversionRate: "观看-成交率（人数）",
  paymentRoi: "支付 ROI",
  netRevenueRoi: "净成交 ROI",
  exposureEntryRate: "曝光进入率",
  returnRate: "退款率",
  gmvAverageOrderValue: "GMV 客单价",
  averageOrderValue: "净成交客单价",
  costPerThousandExposure: "千次曝光成本",
  hourlyExposure: "每小时曝光",
  hourlyViewers: "每小时观看",
  hourlyOrders: "每小时订单",
  hourlyOrderPeople: "每小时订单人数",
  hourlyGmv: "每小时 GMV",
  hourlyNetRevenue: "每小时净成交",
  hourlySpend: "每小时消耗",
  qianchuanSpend: "千川消耗金额",
  qianchuanExposureCount: "曝光次数",
  qianchuanViewers: "累计观看人数",
  qianchuanTotalDealOrders: "整体成交订单数",
  qianchuanTotalPaidAmount: "支付金额",
  qianchuanLiveRefundAmount: "退款金额",
  qianchuanNetPaidAmount: "净支付金额",
  qianchuanNetDealOrders: "净成交订单数",
  qianchuanPaymentRoi: "整体支付 ROI",
  qianchuanNetRevenueRoi: "净成交 ROI",
  qianchuanCostPerThousandExposure: "千次曝光成本",
  qianchuanGpm: "千次观看成交金额",
  qianchuanGmv: "整体成交金额",
  qianchuanNetRevenue: "净成交金额",
  qianchuanTotalOrderCost: "整体成交订单成本",
  qianchuanNetOrderCost: "净成交订单成本",
  qianchuanAverageOrderValue: "整体客单价",
  qianchuanNetAverageOrderValue: "净成交客单价",
  qianchuanRefundOrders1h: "1小时内退款订单数",
  qianchuanRefundAmount1h: "1小时内退款金额",
  qianchuanRefundRate1h: "1小时内退款率",
  qianchuanNetRevenueSettlementRate: "净成交金额结算率",
  qianchuanNetOrderSettlementRate: "净成交订单结算率",
  qianchuanLiveRefundRate: "直播间退款率",
  qianchuanCouponAmount: "整体成交智能优惠券金额",
  qianchuanPlatformSubsidy: "电商平台补贴金额",
  qianchuanPreSaleEstimate: "整体未完结预售订单预估金额",
  qianchuanAvgStayDuration: "直播间平均停留时长",
  qianchuanOnlineViewers: "下播/接播前在线人数",
  qianchuanProductExposure: "直播间商品曝光次数",
  qianchuanProductClicks: "直播间商品点击次数",
  qianchuanComments: "直播间评论次数",
  qianchuanShares: "分享次数",
  qianchuanTips: "打赏次数",
  qianchuanLikesRate: "点赞率",
  qianchuanNewFans: "直播间整体新增粉丝数",
  qianchuanExposureViewRate: "曝光观看率",
  qianchuanProductClickRate: "商品点击率",
  qianchuanFanConversionRate: "粉丝转化率",
  qianchuanShareRate: "分享率",
  qianchuanViewConversionRate: "观看成交转化率",
  qianchuanHourlyGmv: "每小时整体成交金额",
  qianchuanHourlyNetRevenue: "每小时净成交金额",
  qianchuanHourlySpend: "每小时消耗",
  qianchuanHourlyExposure: "每小时曝光",
  qianchuanHourlyViewers: "每小时观看",
  qianchuanHourlyOrders: "每小时整体成交订单数",
  qianchuanHourlyNetOrders: "每小时净成交订单数",
};

const DEMO_METRIC_GROUPS = {
  live: [
    { key: "deal-refund", section: "input", label: "成交与退款", order: 10, fields: ["liveRevenue", "dealItems", "dealPeople", "refundAmount"] },
    { key: "traffic-spend", section: "input", label: "投放与流量", order: 20, fields: ["qianchuanSpend", "cumulativeViewers", "exposureCount", "onlineViewers"] },
    { key: "business", section: "calculated", label: "经营结果", order: 110, fields: ["netRevenue", "viewConversionRate", "revenuePerThousandViews", "gmvAverageOrderValue", "averageOrderValue", "returnRate", "paymentRoi", "netRevenueRoi", "costPerThousandExposure", "exposureEntryRate"] },
    { key: "hourly", section: "calculated", label: "每小时效率", order: 120, fields: ["hourlyExposure", "hourlyViewers", "hourlyOrders", "hourlyOrderPeople", "hourlyGmv", "hourlyNetRevenue", "hourlySpend"] },
  ],
  qianchuan: [
    { key: "commerce", section: "input", label: "成交与消耗", order: 10, fields: ["qianchuanSpend", "qianchuanGmv", "qianchuanNetRevenue", "qianchuanTotalDealOrders", "qianchuanNetDealOrders", "qianchuanTotalPaidAmount", "qianchuanNetPaidAmount"] },
    { key: "refunds", section: "input", label: "退款与补贴", order: 20, fields: ["qianchuanRefundOrders1h", "qianchuanRefundAmount1h", "qianchuanLiveRefundAmount", "qianchuanCouponAmount", "qianchuanPlatformSubsidy", "qianchuanPreSaleEstimate"] },
    { key: "traffic", section: "input", label: "流量与商品", order: 30, fields: ["qianchuanExposureCount", "qianchuanViewers", "qianchuanAvgStayDuration", "qianchuanOnlineViewers", "qianchuanProductExposure", "qianchuanProductClicks"] },
    { key: "engagement", section: "input", label: "互动与粉丝", order: 40, fields: ["qianchuanComments", "qianchuanShares", "qianchuanTips", "qianchuanLikesRate", "qianchuanNewFans"] },
    { key: "cost-roi", section: "calculated", label: "成本与 ROI", order: 110, fields: ["qianchuanTotalOrderCost", "qianchuanNetOrderCost", "qianchuanCostPerThousandExposure", "qianchuanPaymentRoi", "qianchuanNetRevenueRoi"] },
    { key: "quality", section: "calculated", label: "成交质量", order: 120, fields: ["qianchuanNetRevenueSettlementRate", "qianchuanNetOrderSettlementRate", "qianchuanRefundRate1h", "qianchuanLiveRefundRate", "qianchuanAverageOrderValue", "qianchuanNetAverageOrderValue", "qianchuanGpm"] },
    { key: "funnel", section: "calculated", label: "转化漏斗", order: 130, fields: ["qianchuanExposureViewRate", "qianchuanViewConversionRate", "qianchuanProductClickRate", "qianchuanFanConversionRate", "qianchuanShareRate"] },
    { key: "hourly", section: "calculated", label: "每小时效率", order: 140, fields: ["qianchuanHourlyGmv", "qianchuanHourlyNetRevenue", "qianchuanHourlySpend", "qianchuanHourlyExposure", "qianchuanHourlyViewers", "qianchuanHourlyOrders", "qianchuanHourlyNetOrders"] },
  ],
};

const DEMO_FIELD_GROUPS = Object.fromEntries(
  Object.entries(DEMO_METRIC_GROUPS).map(([domain, groups]) => [
    domain,
    Object.fromEntries(groups.flatMap((group) => group.fields.map((key) => [key, group.key]))),
  ])
);

const DEMO_CALCULATED_KEYS = Object.fromEntries(
  Object.entries(DEMO_METRIC_GROUPS).map(([domain, groups]) => [
    domain,
    new Set(groups.filter((group) => group.section === "calculated").flatMap((group) => group.fields)),
  ])
);

function candidateKey(domain, sheetId) {
  return `${domain}:${sheetId}`;
}

function demoMetricRegistry(domain, sheet) {
  const metrics = sheet?.rawMetrics || {};
  const groups = DEMO_METRIC_GROUPS[domain] || [];
  const calculatedKeys = DEMO_CALCULATED_KEYS[domain] || new Set();
  const fieldKeys = [...new Set([...groups.flatMap((group) => group.fields), ...Object.keys(metrics)])];
  return {
    domain,
    schemaVersion: `${domain}-v1`,
    groups: groups.map(({ key, section, label, order }) => ({ key, section, label, order })),
    fields: fieldKeys.map((key) => ({
      key,
      label: DEMO_METRIC_LABELS[key] || key,
      kind: "number",
      group: DEMO_FIELD_GROUPS[domain]?.[key] || (calculatedKeys.has(key) ? "business" : "input"),
      acceptsInput: !calculatedKeys.has(key),
      calculated: calculatedKeys.has(key),
      requiredForCompletion: false,
    })),
  };
}

function buildDemoReview(domain, sheet) {
  const candidates = DEMO_REVIEW_CANDIDATES.get(candidateKey(domain, sheet.id)) || [];
  const sheets = domain === "live"
    ? getLiveDataSheets(sheet.businessDate)
    : getQianchuanDataSheets(sheet.businessDate);
  const predecessor = sheets.find((item) => Number(item.id) === Number(sheet.predecessorSheetId));
  const version = Object.keys(sheet.rawMetrics || {}).length
    ? {
        id: Number(sheet.id),
        createdAt: new Date().toISOString(),
        status: sheet.status,
        baseMetrics: sheet.rawMetrics || {},
        calculatedMetrics: sheet.calculatedMetrics || {},
        finalMetrics: sheet.finalMetrics || {},
      }
    : null;
  return {
    sheet: { ...sheet, revision: Number(sheet.revision || 1), completionBlockers: [] },
    readOnlyReason: null,
    currentVersion: version,
    confirmedVersion: sheet.status === "completed" ? version : null,
    predecessorVersion: null,
    continuationAudits: predecessor
      ? Object.fromEntries(
        Object.entries(sheet.rawMetrics || {})
          .filter(([key]) => predecessor.rawMetrics?.[key] !== undefined)
          .slice(0, 6)
          .map(([key, sourceValue]) => [key, {
            sourceValue,
            predecessorValue: predecessor.rawMetrics[key],
            calculatedValue: sheet.finalMetrics?.[key] ?? null,
          }])
      )
      : {},
    metricVersions: version ? [version] : [],
    inputVersions: candidates,
    completionBlockers: [],
    metricRegistry: demoMetricRegistry(domain, sheet),
    reopenPlan: { required: false, completedSheets: [] },
  };
}

function addDemoCandidate(domain, sheetId, sourceType, body = {}) {
  const key = candidateKey(domain, sheetId);
  const items = DEMO_REVIEW_CANDIDATES.get(key) || [];
  const candidate = {
    id: 90_000 + items.length + Number(sheetId),
    sourceType,
    status: "pending",
    reviewReasonCode: "SHEET_INPUT_MANUAL_REVIEW_REQUIRED",
    createdAt: new Date().toISOString(),
    capturedAt: new Date().toISOString(),
    basePatch: body.basePatch || {},
    evidence: [],
    sourceMetadata: {
      calculationReason: sourceType === "manual_calculated" ? body.reason || "演示人工核算" : null,
      ocrRaw: sourceType === "ocr_manual" ? { text: "演示 OCR 预览" } : null,
    },
  };
  DEMO_REVIEW_CANDIDATES.set(key, [...items, candidate]);
  return candidate;
}

function updateDemoCandidate(inputVersionId, patch) {
  for (const [key, items] of DEMO_REVIEW_CANDIDATES.entries()) {
    const index = items.findIndex((item) => Number(item.id) === Number(inputVersionId));
    if (index < 0) continue;
    const next = { ...items[index], ...patch };
    const copied = [...items];
    copied[index] = next;
    DEMO_REVIEW_CANDIDATES.set(key, copied);
    return next;
  }
  return null;
}

function buildDemoIntegrity(domain, sheets = []) {
  const items = sheets.map((sheet) => {
    const candidates = DEMO_REVIEW_CANDIDATES.get(candidateKey(domain, sheet.id)) || [];
    const pendingCandidateCount = candidates.filter((item) => item.status === "pending").length;
    const adopted = candidates.find((item) => item.status === "adopted") || null;
    const completed = sheet.status === "completed";
    const missing = sheet.status === "pending";
    return {
      sheetId: Number(sheet.id),
      inputState: completed ? "confirmed" : missing ? "missing" : "received",
      latestSourceType: adopted?.sourceType || null,
      pendingCandidateCount,
      adoptedInputVersionId: adopted?.id || null,
      waitingPredecessor: sheet.status === "waiting_predecessor",
      needsReview: sheet.status === "needs_review",
    };
  });
  const counts = {
    missingInput: items.filter((item) => item.inputState === "missing").length,
    pendingCandidate: items.reduce((total, item) => total + item.pendingCandidateCount, 0),
    needsReview: items.filter((item) => item.needsReview).length,
    waitingPredecessor: items.filter((item) => item.waitingPredecessor).length,
  };
  return {
    state: Object.values(counts).some((value) => value > 0) ? "partial" : "complete",
    counts,
    items,
  };
}

function buildDemoPendingMessages() {
  const messages = [];
  const domains = [
    { key: "live", path: "/live-data", label: "直播数据", sheets: getLiveDataSheets(getToday()) },
    { key: "qianchuan", path: "/qianchuan-data", label: "千川数据", sheets: getQianchuanDataSheets(getToday()) },
  ];
  for (const domain of domains) {
    for (const sheet of domain.sheets) {
      const href = `${domain.path}?date=${encodeURIComponent(sheet.businessDate)}&sheetId=${sheet.id}`;
      for (const candidate of DEMO_REVIEW_CANDIDATES.get(candidateKey(domain.key, sheet.id)) || []) {
        if (candidate.status !== "pending") continue;
        messages.push({
          id: `sheet-input:${domain.key}:${candidate.id}`,
          kind: "input_candidate",
          title: `${domain.label} · ${sheet.hostName}`,
          message: "等待人工核对",
          href: `${href}&candidateId=${candidate.id}`,
          createdAt: candidate.createdAt,
        });
      }
      if (sheet.status === "needs_review") {
        messages.push({
          id: `sheet-confirmation:${domain.key}:${sheet.id}`,
          kind: "sheet_confirmation",
          title: `${domain.label} · ${sheet.hostName}待确认`,
          message: "请核对当前结果后确认",
          href,
          createdAt: new Date().toISOString(),
        });
      }
    }
  }
  return { messages, total: messages.length };
}

function handleDataSheetPendingMessages(method, pathname) {
  if (method === "GET" && pathname === "/api/data-sheet-pending-messages") {
    return ok(buildDemoPendingMessages());
  }
  return null;
}

function handleSchedule(method, pathname, searchParams, body) {
  if (method === "GET" && pathname === "/api/schedules/operating-products") return ok(DEMO_OPERATING_PRODUCTS);
  if (method === "GET" && pathname === "/api/schedules/accounts") {
    return ok(getLiveAccounts());
  }
  if (method === "POST" && pathname === "/api/schedules/accounts") {
    const displayName = String(body?.displayName || "").trim();
    if (!displayName) return badRequest("请填写账号名称");
    return ok(addLiveAccount(displayName));
  }
  const accountConfirmMatch = pathname.match(/^\/api\/schedules\/accounts\/(\d+)\/confirm$/);
  if (method === "POST" && accountConfirmMatch) {
    const account = confirmLiveAccount(accountConfirmMatch[1]);
    return account ? ok(account) : notFound("账号不存在");
  }
  const accountRenameMatch = pathname.match(/^\/api\/schedules\/accounts\/(\d+)$/);
  if (method === "PATCH" && accountRenameMatch) {
    const account = renameLiveAccount(accountRenameMatch[1], body?.displayName);
    return account ? ok(account) : badRequest("请填写账号名称");
  }
  const accountMergeMatch = pathname.match(/^\/api\/schedules\/accounts\/(\d+)\/merge$/);
  if (method === "POST" && accountMergeMatch) {
    const account = mergeLiveAccount(accountMergeMatch[1], body?.targetAccountId);
    return account ? ok(account) : badRequest("只能将候选账号合并到已确认账号");
  }
  if (method === "GET" && pathname === "/api/schedules/send-configs") {
    return ok(getSendConfigs());
  }
  if (method === "POST" && pathname === "/api/schedules/send-configs") {
    if (!String(body?.name || "").trim() || !String(body?.chatId || "").trim()) {
      return badRequest("请填写配置名称和飞书群 chat_id");
    }
    return ok(addSendConfig(body));
  }
  const sendConfigMatch = pathname.match(/^\/api\/schedules\/send-configs\/(\d+)$/);
  if (method === "PUT" && sendConfigMatch) {
    const config = updateSendConfig(sendConfigMatch[1], body);
    return config ? ok(config) : notFound("发送配置不存在");
  }
  if (method === "GET" && pathname === "/api/schedules/rooms") {
    return ok(ROOMS);
  }
  if (method === "GET" && pathname === "/api/schedules/streamers") {
    return ok(STREAMERS);
  }
  const streamerDetailMatch=pathname.match(/^\/api\/schedules\/streamers\/(\d+)(\/workload)?$/);
  if(method==="GET"&&streamerDetailMatch) {
    const streamer=STREAMERS.find(item=>Number(item.id)===Number(streamerDetailMatch[1]));
    if(!streamer) return notFound("主播不存在");
    return ok(streamerDetailMatch[2]?streamerWorkloadDemo(streamer.id,searchParams):streamerDetailDemo(streamer,getToday()));
  }
  if (method === "GET" && pathname === "/api/schedules/streamers/identity-issues") {
    return ok([
      {
        id: 901,
        scheduleEntryId: 901,
        scheduleDate: getToday(),
        roomName: ROOMS[0]?.name || "演示直播间",
        hostNameSnapshot: "演示历史主播",
        candidateStreamerIds: [STREAMERS[0]?.id].filter(Boolean),
        reason: "legacy_qualified_name",
        status: "pending",
      },
    ]);
  }
  if (method === "GET" && pathname === "/api/schedules/week") {
    const start = searchParams.get("start");
    const room = searchParams.get("room");
    const entries = getScheduleEntries(start, room);
    return ok(entries);
  }
  if (method === "GET" && pathname === "/api/schedules/range") {
    const start = searchParams.get("start");
    const room = searchParams.get("room");
    const entries = getScheduleEntries(start, room);
    return ok(entries);
  }
  if (method === "GET" && pathname === "/api/schedules/control-shifts") {
    return ok(
      getControlShiftReports(
        searchParams.get("start"),
        searchParams.get("end")
      )
    );
  }
  if (method === "GET" && pathname === "/api/schedules/projections") {
    return ok([
      {
        businessDate: getToday(),
        projectionType: "data_sheets",
        status: "blocked",
        code: "SHEET_PROJECTION_FACTUAL_CONFLICT",
        generation: 1,
        attemptCount: 0,
      },
    ]);
  }
  if (method === "POST" && /^\/api\/schedules\/projections\/[^/]+\/[^/]+\/retry$/.test(pathname)) {
    const [, , , , businessDate, projectionType] = pathname.split("/");
    return ok({
      businessDate,
      projectionType,
      status: "pending",
      code: "PROJECTION_PENDING",
      generation: 2,
      attemptCount: 0,
    });
  }
  if (method === "POST" && pathname === "/api/schedules/rooms") {
    const room = addRoom(body);
    return ok(room);
  }
  if (method === "PUT" && pathname.startsWith("/api/schedules/rooms/")) {
    const slot = pathname.split("/").pop();
    const room = updateRoom(slot, body);
    if (!room) return notFound();
    return ok(room);
  }
  if (method === "DELETE" && pathname.startsWith("/api/schedules/rooms/")) {
    const slot = pathname.split("/").pop();
    const removed = removeRoom(slot);
    if (!removed) return notFound();
    return ok(removed);
  }
  if (method === "POST" && pathname === "/api/schedules") {
    const created = addScheduleEntry(body);
    return ok(created);
  }
  if (method === "PATCH" && /^\/api\/schedules\/\d+\/correction$/.test(pathname)) {
    const id = pathname.split("/")[3];
    const corrected = updateScheduleEntry(id, {
      ...body,
      isLocked: true,
      isCorrected: true,
      correctionCount: 1,
      revision: Number(body?.revision || 1) + 1,
    });
    if (!corrected) return notFound();
    return ok({
      entry: corrected,
      correction: {
        id: Date.now(),
        scheduleEntryId: Number(id),
        reason: body?.reason || "",
      },
    });
  }
  if (method === "GET" && /^\/api\/schedules\/\d+\/corrections$/.test(pathname)) {
    return ok([]);
  }
  if (method === "PUT" && pathname.startsWith("/api/schedules/")) {
    const id = pathname.split("/").pop();
    const updated = updateScheduleEntry(id, body);
    if (!updated) return notFound();
    return ok(updated);
  }
  if (method === "DELETE" && pathname.startsWith("/api/schedules/")) {
    const id = pathname.split("/").pop();
    const removed = deleteScheduleEntry(id);
    if (!removed) return notFound();
    return ok({ id });
  }
  if (method === "POST" && pathname === "/api/schedules/share-day/revoke") {
    const deliveries = Array.isArray(body?.deliveries) ? body.deliveries : [];
    return ok({
      requestedCount: deliveries.length,
      revokedCount: deliveries.length,
      failedCount: 0,
      deliveries: deliveries.map((delivery) => ({
        ...delivery,
        status: "revoked",
        error: null,
      })),
    });
  }
  if (method === "POST" && pathname === "/api/schedules/share-day") {
    const date = body?.date || getToday();
    const roomName = body?.roomName || "演示直播间";
    const entries = getScheduleEntries(date, roomName);
    const delivery = {
      messageId: `om_demo_${Date.now()}`,
      rooms: [roomName],
      target: { chatId: body?.target?.chatId || "oc_demo", receiveIdType: "chat_id" },
    };
    return ok({
      date,
      roomName,
      count: entries.length,
      sentCount: 1,
      messageId: delivery.messageId,
      target: delivery.target,
      deliveries: [delivery],
    });
  }
  if (method === "POST" && pathname === "/api/schedules/import") {
    return ok({ imported: 0 });
  }
  return null;
}

function handleStreamer(method, pathname, searchParams, body) {
  if (method === "POST" && pathname === "/api/schedules/streamers") {
    const id = Math.max(...STREAMERS.map((s) => s.id), 0) + 1;
    const created = { ...body, id, isActive: true };
    STREAMERS.push(created);
    return ok(created);
  }
  if (method === "PUT" && pathname.startsWith("/api/schedules/streamers/")) {
    const id = Number(pathname.split("/").pop());
    const index = STREAMERS.findIndex((s) => s.id === id);
    if (index === -1) return notFound();
    STREAMERS[index] = { ...STREAMERS[index], ...body, id };
    return ok(STREAMERS[index]);
  }
  if (method === "DELETE" && pathname.startsWith("/api/schedules/streamers/")) {
    const id = Number(pathname.split("/").pop());
    const index = STREAMERS.findIndex((s) => s.id === id);
    if (index === -1) return notFound();
    const removed = STREAMERS.splice(index, 1)[0];
    return ok(removed);
  }
  return null;
}

// Per-domain demo evidence only; never calls storage, OCR, or a production API.
const demoBackups = new Map();
let demoBackupId = 900000;
function backupRows(domain, id) {
  const key = `${domain}:${id}`;
  if (!demoBackups.has(key)) demoBackups.set(key, Array.from({ length: Number(id) % 3 }, (_, index) => ({
    id: ++demoBackupId, originalFilename: `历史截图-${index + 1}.png`, status: index ? 'failed' : 'stored',
    uploadedAt: '2026-09-19T12:00:00Z', requestId: null,
  })));
  return demoBackups.get(key);
}
function withBackupSummary(domain, sheet) {
  return { ...sheet, screenshotBackup: { state: 'known', count: backupRows(domain, sheet.id).length } };
}
function handleScreenshotBackup(method, pathname, searchParams, body) {
  const match = pathname.match(/^\/api\/(live|qianchuan)-data-sheets\/(\d+)\/screenshot-backups$/);
  if (!match) return null;
  const rows = backupRows(match[1], match[2]);
  if (method === 'POST') {
    let snapshot = rows.find(row => row.requestId === body?.requestId);
    if (!snapshot) {
      snapshot = { id: ++demoBackupId, requestId: body.requestId, originalFilename: body.image?.name || '粘贴截图.png',
        uploadedAt: new Date().toISOString(), status: 'stored', ocrStatus: 'not_requested' };
      rows.unshift(snapshot);
    }
    return ok({ snapshot });
  }
  if (method === 'GET' && searchParams.has('requestId')) return ok({ snapshot: rows.find(row => row.requestId === searchParams.get('requestId')) || null });
  if (method === 'GET') {
    const filtered = [...rows].sort((a, b) => b.id - a.id).filter(row => !searchParams.has('beforeId') || row.id < Number(searchParams.get('beforeId')));
    const snapshots = filtered.slice(0, 20);
    return ok({ snapshots, nextBeforeId: filtered.length > 20 ? snapshots.at(-1).id : null });
  }
  return null;
}

function handleLiveDataSheet(method, pathname, searchParams, body) {
  if (method === "GET" && pathname === "/api/live-data-sheets") {
    const date = searchParams.get("date") || getToday();
    const sheets = getLiveDataSheets(date).map(sheet => withBackupSummary('live', sheet));
    return ok({ businessDate: date, sheets, issues: [], integrity: buildDemoIntegrity("live", sheets) });
  }
  if (method === "GET" && /^\/api\/live-data-sheets\/\d+\/review$/.test(pathname)) {
    const id = pathname.split("/")[3];
    const sheet = findLiveDataSheet(id) || getLiveDataSheets(getToday()).find((item) => String(item.id) === id);
    return sheet ? ok(buildDemoReview("live", sheet)) : notFound();
  }
  if (method === "GET" && /^\/api\/live-data-sheets\/\d+$/.test(pathname)) {
    const id = pathname.split("/").pop();
    const sheet =
      findLiveDataSheet(id) ||
      getLiveDataSheets(getToday()).find((item) => String(item.id) === id);
    if (!sheet) return notFound();
    return ok(sheet);
  }
  if (method === "POST" && /^\/api\/live-data-sheets\/\d+\/ocr-previews$/.test(pathname)) {
    const id = Number(pathname.split("/")[3]);
    return ok({ id: ++demoOcrPreviewId, snapshotId: body?.snapshotId || 3, basePatch: {liveRevenue:{value:0,raw:'0'},refundAmount:{value:28,raw:'28'}}, sourceMetadata: { ocrRaw: { text: "演示固定 OCR 样本，不调用真实识别" } } });
  }
  if (method === "POST" && /^\/api\/live-data-sheets\/\d+\/ocr-inputs$/.test(pathname)) {
    const id = Number(pathname.split("/")[3]);
    const candidate = addDemoCandidate("live", id, "ocr_manual", body);
    return ok({ accepted: false, pending: true, inputVersionId: candidate.id, code: "SHEET_INPUT_MANUAL_REVIEW_REQUIRED" });
  }
  if (method === "POST" && /^\/api\/live-data-sheets\/\d+\/manual-inputs$/.test(pathname)) {
    const id = Number(pathname.split("/")[3]);
    const candidate = addDemoCandidate("live", id, "manual_calculated", body);
    return ok({ accepted: false, pending: true, inputVersionId: candidate.id, code: "SHEET_INPUT_MANUAL_REVIEW_REQUIRED" });
  }
  if (method === "POST" && /^\/api\/live-data-sheets\/\d+\/input-candidates\/\d+\/adopt$/.test(pathname)) {
    const candidate = updateDemoCandidate(pathname.split("/")[5], { status: "adopted" });
    return candidate ? ok({ accepted: true, status: 200 }) : notFound();
  }
  if (method === "POST" && /^\/api\/live-data-sheets\/\d+\/metric-versions\/\d+\/restore$/.test(pathname)) {
    return ok({ accepted: true, status: 200, code: "SHEET_METRIC_VERSION_RESTORED" });
  }
  if (method === "POST" && /^\/api\/live-data-sheets\/input-candidates\/\d+\/ignore$/.test(pathname)) {
    const candidate = updateDemoCandidate(pathname.split("/")[4], { status: "ignored", ignoredReason: body.reason || "演示忽略" });
    return candidate ? ok({ ignored: true }) : notFound();
  }
  if (method === "POST" && /^\/api\/live-data-sheets\/\d+\/confirm$/.test(pathname)) {
    const id = pathname.split("/")[3];
    updateLiveDataSheet(id, { status: "completed" });
    return ok({ success: true });
  }
  if (method === "POST" && /^\/api\/live-data-sheets\/\d+\/not-started$/.test(pathname)) {
    const id = pathname.split("/")[3];
    updateLiveDataSheet(id, { status: "not_started" });
    return ok({ success: true });
  }
  if (method === "POST" && /^\/api\/live-data-sheets\/\d+\/reset$/.test(pathname)) {
    const id = pathname.split("/")[3];
    updateLiveDataSheet(id, {
      status: "pending",
      rawMetrics: {},
      normalizedMetrics: {},
      calculatedMetrics: {},
      finalMetrics: {},
    });
    return ok({ success: true });
  }
  if (method === "PATCH" && /^\/api\/live-data-sheets\/\d+\/context$/.test(pathname)) {
    const id = pathname.split("/")[3];
    updateLiveDataSheet(id, body);
    return ok({ success: true });
  }
  if (method === "PATCH" && /^\/api\/live-data-sheets\/\d+\/continuation$/.test(pathname)) {
    const id = pathname.split("/")[3];
    updateLiveDataSheet(id, { predecessorSheetId: body.predecessorSheetId || null });
    return ok({ success: true });
  }
  return null;
}

function handleQianchuanDataSheet(method, pathname, searchParams, body) {
  if (method === "GET" && pathname === "/api/qianchuan-data-sheets") {
    const date = searchParams.get("date") || getToday();
    const sheets = getQianchuanDataSheets(date).map(sheet => withBackupSummary('qianchuan', sheet));
    return ok({ businessDate: date, sheets, issues: [], integrity: buildDemoIntegrity("qianchuan", sheets) });
  }
  if (method === "GET" && /^\/api\/qianchuan-data-sheets\/\d+\/review$/.test(pathname)) {
    const id = pathname.split("/")[3];
    const sheet = findQianchuanDataSheet(id) || getQianchuanDataSheets(getToday()).find((item) => String(item.id) === id);
    return sheet ? ok(buildDemoReview("qianchuan", sheet)) : notFound();
  }
  if (method === "GET" && /^\/api\/qianchuan-data-sheets\/\d+$/.test(pathname)) {
    const id = pathname.split("/").pop();
    const sheet =
      findQianchuanDataSheet(id) ||
      getQianchuanDataSheets(getToday()).find((item) => String(item.id) === id);
    if (!sheet) return notFound();
    return ok(sheet);
  }
  if (method === "POST" && /^\/api\/qianchuan-data-sheets\/\d+\/ocr-previews$/.test(pathname)) {
    const id = Number(pathname.split("/")[3]);
    return ok({ id: ++demoOcrPreviewId, snapshotId: body?.snapshotId || 4, basePatch: {qianchuanSpend:{value:0,raw:'0'},qianchuanGmv:{value:320,raw:'320'}}, sourceMetadata: { ocrRaw: { text: "演示固定 OCR 样本，不调用真实识别" } } });
  }
  if (method === "POST" && /^\/api\/qianchuan-data-sheets\/\d+\/ocr-inputs$/.test(pathname)) {
    const id = Number(pathname.split("/")[3]);
    const candidate = addDemoCandidate("qianchuan", id, "ocr_manual", body);
    return ok({ accepted: false, pending: true, inputVersionId: candidate.id, code: "SHEET_INPUT_MANUAL_REVIEW_REQUIRED" });
  }
  if (method === "POST" && /^\/api\/qianchuan-data-sheets\/\d+\/manual-inputs$/.test(pathname)) {
    const id = Number(pathname.split("/")[3]);
    const candidate = addDemoCandidate("qianchuan", id, "manual_calculated", body);
    return ok({ accepted: false, pending: true, inputVersionId: candidate.id, code: "SHEET_INPUT_MANUAL_REVIEW_REQUIRED" });
  }
  if (method === "POST" && /^\/api\/qianchuan-data-sheets\/\d+\/input-candidates\/\d+\/adopt$/.test(pathname)) {
    const candidate = updateDemoCandidate(pathname.split("/")[5], { status: "adopted" });
    return candidate ? ok({ accepted: true, status: 200 }) : notFound();
  }
  if (method === "POST" && /^\/api\/qianchuan-data-sheets\/\d+\/metric-versions\/\d+\/restore$/.test(pathname)) {
    return ok({ accepted: true, status: 200, code: "SHEET_METRIC_VERSION_RESTORED" });
  }
  if (method === "POST" && /^\/api\/qianchuan-data-sheets\/input-candidates\/\d+\/ignore$/.test(pathname)) {
    const candidate = updateDemoCandidate(pathname.split("/")[4], { status: "ignored", ignoredReason: body.reason || "演示忽略" });
    return candidate ? ok({ ignored: true }) : notFound();
  }
  if (method === "POST" && /^\/api\/qianchuan-data-sheets\/\d+\/confirm$/.test(pathname)) {
    const id = pathname.split("/")[3];
    updateQianchuanDataSheet(id, { status: "completed" });
    return ok({ success: true });
  }
  if (method === "POST" && /^\/api\/qianchuan-data-sheets\/\d+\/reset$/.test(pathname)) {
    const id = pathname.split("/")[3];
    updateQianchuanDataSheet(id, { status: "pending", calculatedMetrics: {}, finalMetrics: {} });
    return ok({ success: true });
  }
  return null;
}

function toShanghaiDateString(isoString) {
  const date = new Date(isoString);
  const shanghai = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  return shanghai.toISOString().slice(0, 10);
}

function filterAnalysisByDateRange(analysis, fromDate, toDate) {
  if (!fromDate && !toDate) return analysis;
  const min = fromDate || "1970-01-01";
  const max = toDate || "2099-12-31";
  const trendPoints = analysis.trendPoints.filter((point) => {
    const date = toShanghaiDateString(point.capturedAt);
    return date >= min && date <= max;
  });
  return { ...analysis, trendPoints };
}

function handleQianchuanMaterials(method, pathname, searchParams) {
  if (method === "GET" && pathname === "/api/qianchuan-materials/assets") {
    const analysis = getMaterialsAnalysis();
    const filtered = filterAnalysisByDateRange(
      analysis,
      searchParams.get("fromDate"),
      searchParams.get("toDate")
    );
    return ok(filtered);
  }
  if (method === "GET" && pathname === "/api/qianchuan-materials/sheets") {
    return ok([]);
  }
  if (method === "GET" && pathname === "/api/qianchuan-materials/tasks") {
    return ok([]);
  }
  return null;
}

function handleQianchuanPlans(method, pathname, searchParams, body) {
  if (method === "GET" && pathname === "/api/qianchuan-plans") {
    return ok(getQianchuanPlans());
  }
  if (method === "POST" && pathname === "/api/qianchuan-plans") {
    return ok(addQianchuanPlan(body));
  }
  if (method === "PATCH" && pathname.startsWith("/api/qianchuan-plans/")) {
    const id = pathname.split("/").pop();
    const updated = updateQianchuanPlan(id, body);
    return updated ? ok(updated) : notFound();
  }
  if (method === "DELETE" && pathname.startsWith("/api/qianchuan-plans/")) {
    const id = pathname.split("/").pop();
    const removed = removeQianchuanPlan(id);
    return removed ? ok({ ...removed, deleted: true }) : notFound();
  }
  return null;
}

function handleComparison(method, pathname, searchParams) {
  if (method !== "GET") return null;
  const source = searchParams.get("source") === "qianchuan" ? "qianchuan" : "live";
  const productId = searchParams.get("productId");
  const accountId = searchParams.get("accountId");
  const groupKey = searchParams.get("groupKey");
  if (pathname === "/api/streamer-comparison/performance") {
    return ok(buildDemoStreamerPerformance({source,productId,accountId,startDate:searchParams.get("startDate"),endDate:searchParams.get("endDate")}));
  }
  if (pathname === "/api/live-comparison/chains") {
    return ok(buildDemoProductChains({
      source,
      productId, accountId, groupKey,
      startDate: searchParams.get("startDate"),
      endDate: searchParams.get("endDate"),
    }));
  }
  if (pathname === "/api/streamer-comparison/overview") {
    const streamerIds = String(searchParams.get("streamerIds") || "")
      .split(",")
      .filter(Boolean);
    return ok(buildDemoProductStreamerOverview({
      source,
      productId, accountId, groupKey,
      mode: searchParams.get("mode") === "self" ? "self" : "inter",
      startDate: searchParams.get("startDate"),
      endDate: searchParams.get("endDate"),
      focusStreamerId: searchParams.get("focusStreamerId"),
      streamerIds,
      }));
  }
  if (pathname === "/api/streamer-comparison/availability") {
    return ok(buildDemoProductStreamerAvailability({
      source,
      productId, accountId, groupKey,
      mode: searchParams.get("mode") === "self" ? "self" : "inter",
      startDate: searchParams.get("startDate"),
      endDate: searchParams.get("endDate"),
    }));
  }
  return null;
}

function handleCompetitors(method, pathname, _searchParams, body = {}) {
  if (method === "GET" && pathname === "/api/competitors/profiles") {
    return ok(getCompetitorProfiles());
  }
  if (method === "GET" && pathname === "/api/competitors/sessions") {
    return ok(getCompetitorSessions());
  }
  if (method === "PATCH" && /^\/api\/competitors\/profiles\/[^/]+\/note$/.test(pathname)) {
    const uid = decodeURIComponent(pathname.split("/")[4]);
    const profile = updateCompetitorProfileNote(uid, body.note);
    return profile ? ok(profile) : notFound();
  }
  if (method === "DELETE" && pathname.startsWith("/api/competitors/profiles/")) {
    const uid = decodeURIComponent(pathname.split("/").pop());
    removeCompetitorProfile(uid);
    return ok({ uid });
  }
  if (method === "DELETE" && pathname === "/api/competitors") {
    clearCompetitors();
    return ok({ cleared: true });
  }
  return null;
}

function collectionDemoData() {
  const businessDate = shanghaiBusinessDate();
  const todayAtSeven = new Date();
  todayAtSeven.setHours(7, 0, 0, 0);
  const platformCategoryPath = {
    catalogVersion: "demo-buyin-catalog-v1",
    confirmedAt: new Date().toISOString(),
    leafId: "1000001345",
    nodes: [
      { id: "7", parentId: null, name: "智能家居", level: 1 },
      { id: "1000001142", parentId: "7", name: "五金/工具", level: 2 },
      { id: "1000001145", parentId: "1000001142", name: "机电五金", level: 3 },
      { id: "1000001345", parentId: "1000001145", name: "泵", level: 4 },
    ],
  };
  const sessions = [{
    id: 11,
    containerId: "demo-douyin-shop-session",
    label: "水泵抖店",
    deviceLabel: "演示采集电脑",
    status: "ready",
    readiness: { isReady: true },
  }];

  const targets = [
    {
      id: 101,
      douyinAccountId: "beauty_live_a",
      targetKind: "enterprise",
      name: "美妆直播间 A",
      collectionSessionId: 11,
      collectionSessionLabel: "水泵抖店",
      platformCategoryPath,
      analysisSegment: "彩妆",
    },
    {
      id: 102,
      douyinAccountId: "beauty_live_b",
      targetKind: "creator",
      name: "美妆直播间 B",
      collectionSessionId: 11,
      collectionSessionLabel: "水泵抖店",
      platformCategoryPath,
      analysisSegment: "护肤",
    },
    {
      id: 103,
      douyinAccountId: "skincare_live_c",
      targetKind: "creator",
      name: "护肤直播间 C",
      collectionSessionId: 11,
      collectionSessionLabel: "水泵抖店",
      platformCategoryPath,
      analysisSegment: "护肤",
    },
  ];

  return {
    accounts: [
      {
        id: 1,
        name: "智能家居旗舰店",
        categories: ["智能家居", "3C数码家电"],
        status: "active",
      },
    ],
    sessions,
    categoryCatalog: {
      catalogVersion: platformCategoryPath.catalogVersion,
      capabilityRevision: 1,
      checkedAt: platformCategoryPath.confirmedAt,
      supportedLeafIds: [platformCategoryPath.leafId],
      nodes: platformCategoryPath.nodes,
    },
    targets,
    runs: [
      {
        id: 1001,
        watchTargetId: 101,
        status: "succeeded",
        triggerType: "scheduled",
        businessDate,
        scheduledFor: todayAtSeven.toISOString(),
        claimedAt: new Date(todayAtSeven.getTime() + 2 * 60_000).toISOString(),
        finishedAt: new Date(todayAtSeven.getTime() + 5 * 60_000).toISOString(),
        resultSnapshot: { recordCount: 32, evidenceUrl: "https://example.local/evidence/1001" },
      },
      {
        id: 1002,
        watchTargetId: 102,
        status: "login_required",
        triggerType: "scheduled",
        businessDate,
        scheduledFor: todayAtSeven.toISOString(),
        errorMessage: "精选联盟会话需要重新登录",
        resultSnapshot: { recordCount: 0 },
      },
    ],
  };
}

function handleCompetitorCollection(method, pathname) {
  if (method !== "GET") return null;
  const data = collectionDemoData();
  if (pathname === "/api/competitors/collection/access-accounts") return ok(data.accounts);
  if (pathname === "/api/competitors/collection/targets") return ok(data.targets);
  if (pathname === "/api/competitors/collection/runs") return ok(data.runs);
  if (pathname === "/api/competitors/collection/sessions") return ok(data.sessions);
  if (pathname === "/api/competitors/collection/health") return ok({ scheduleWindow: { start: "12:00", end: "12:15", label: "12:00–12:15" }, counts: {} });
  if (/^\/api\/competitors\/collection\/sessions\/\d+\/categories$/.test(pathname)) return ok(data.categoryCatalog);
  return null;
}

function handleCapture(method, pathname, searchParams) {
  if (method === "GET" && pathname === "/api/capture-lab/runs") {
    return ok(buildCaptureRuns());
  }
  if (method === "GET" && pathname === "/api/capture/executors") {
    return ok(buildCaptureExecutors());
  }
  if (method === "GET" && pathname === "/api/capture/tasks") {
    return ok(buildCaptureTasks());
  }
  return null;
}

function handleBrowserSessions(method, pathname, searchParams, body = {}) {
  if (method === "GET" && pathname === "/api/browser-sessions/devices") {
    return ok(getBrowserSessionDevices());
  }
  if (method === "GET" && pathname === "/api/browser-sessions/connections") {
    return ok(getBrowserSessionConnections());
  }
  if (method === "GET" && pathname === "/api/browser-sessions/connections/identity-audit") {
    const connections = getBrowserSessionConnections();
    const assigned = connections.filter((connection) => Number(connection.accountId) > 0);
    const uniqueIds = new Set(
      assigned.map((connection) => `${connection.sourceType}:${connection.accountId}`)
    ).size;
    return ok({
      total: connections.length,
      assigned: assigned.length,
      uniqueIds,
      missing: connections.length - assigned.length,
      duplicates: assigned.length - uniqueIds,
      isReady: assigned.length === connections.length && assigned.length === uniqueIds,
    });
  }
  if (method === "POST" && pathname === "/api/browser-sessions/connection-identity-migrations/preview") {
    const connectionId = Number(body?.sourceConnectionIds?.[0]);
    const connection = getBrowserSessionConnections().find(
      (item) => item.connectionId === connectionId
    );
    if (!connection) {
      return ok({ sourceConnectionIds: [connectionId], items: [{ connectionId, status: "not_found" }] });
    }
    const candidateAccounts = getBrowserSessionMigrationCandidates(connectionId);
    return ok({
      sourceConnectionIds: [connectionId],
      items: [{
        connection,
        previewRevision: `demo:${connectionId}:${connection.accountId || 0}`,
        lifecycleState: "active",
        candidateAccounts,
        pendingCaptureCount: 0,
        leaseActive: false,
        status: connection.accountId ? "already_migrated" : "ready",
      }],
    });
  }
  if (method === "POST" && pathname === "/api/browser-sessions/connection-identity-migrations/apply") {
    const source = migrateBrowserSessionConnection(body?.sourceConnectionId, {
      accountId: body?.targetAccountId,
    });
    if (!source) return badRequest("请选择有效的全局账号");
    return ok({ status: "upgraded", source, target: source, requiresRebind: false });
  }
  const actionMatch = pathname.match(
    /^\/api\/browser-sessions\/devices\/([^/]+)\/(authorize|revoke)$/
  );
  if (method === "POST" && actionMatch) {
    const device = updateBrowserSessionDevice(
      decodeURIComponent(actionMatch[1]),
      actionMatch[2] === "authorize" ? "authorized" : "revoked"
    );
    return device ? ok(device) : notFound("浏览器会话设备不存在");
  }
  const deviceDeleteMatch = pathname.match(
    /^\/api\/browser-sessions\/devices\/([^/]+)$/
  );
  if (method === "DELETE" && deviceDeleteMatch) {
    return ok({ id: decodeURIComponent(deviceDeleteMatch[1]), deleted: true });
  }
  if (method === "DELETE" && pathname === "/api/browser-sessions/connections") {
    return ok({
      sourceType: searchParams.get("sourceType"),
      roomName: searchParams.get("roomName"),
      accountName: searchParams.get("accountName"),
      deleted: true,
    });
  }
  return null;
}

const demoSheetSynced = new Set();
export function handleRequest(method, path, body) {
  const { pathname, searchParams } = parseUrl(path);
  if (method === "POST" && pathname === "/api/schedule-sheet-sync/execute") { demoSheetSynced.add(body.scheduleId); return ok({ state: "succeeded", row: 51 }); }
  if (method === "POST" && pathname === "/api/schedule-sheet-sync/preview") {
    return ok({ previewOnly: true, writesEnabled: true, items: (body?.scheduleIds || []).map((scheduleId, index) => index % 3 === 2
      ? { scheduleId, eligibility: "blocked", reason: "SYNC_TARGET_UNRESOLVED" }
      : { scheduleId, fingerprint: "a".repeat(64), operationId: "00000000-0000-4000-8000-000000000001", eligibility: index % 3 || demoSheetSynced.has(scheduleId) ? "already_synced" : "eligible", draft: {
        values: { date: getToday(), accountName: "演示账号", timeRange: "20:00–次日 00:00", hostName: "演示主播" },
        target: { spreadsheetToken: "demo-workbook-not-real", sheetId: "demo-month", region: index % 2 ? "right" : "left" }
      } }) });
  }

  const handlers = [
    handleScreenshotBackup,
    handleStreamer,
    handleSchedule,
    handleDataSheetPendingMessages,
    handleLiveDataSheet,
    handleQianchuanDataSheet,
    handleQianchuanMaterials,
    handleQianchuanPlans,
    handleComparison,
    handleCompetitors,
    handleCompetitorCollection,
    handleCapture,
    handleBrowserSessions,
  ];

  for (const handler of handlers) {
    const result = handler(method, pathname, searchParams, body);
    if (result !== null) return result;
  }

  const err = new Error(`Demo: unsupported endpoint ${method} ${pathname}`);
  err.status = 404;
  return err;
}
