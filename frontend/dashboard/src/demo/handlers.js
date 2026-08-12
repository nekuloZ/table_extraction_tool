import {
  ROOMS,
  STREAMERS,
  OPERATORS,
  getToday,
  addRoom,
  updateRoom,
  removeRoom,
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
  setLiveDataSheets,
  findLiveDataSheet,
  updateLiveDataSheet,
  addLiveDataSheet,
  removeLiveDataSheet,
} from "./fixtures/liveDataSheets";
import {
  getQianchuanDataSheets,
  setQianchuanDataSheets,
  findQianchuanDataSheet,
  updateQianchuanDataSheet,
  addQianchuanDataSheet,
  removeQianchuanDataSheet,
} from "./fixtures/qianchuanDataSheets";
import { getMaterialsAnalysis } from "./fixtures/qianchuanMaterials";
import {
  addQianchuanPlan,
  getQianchuanPlans,
  removeQianchuanPlan,
  updateQianchuanPlan,
} from "./fixtures/qianchuanPlans";
import { buildComparisonData, buildHostSessions } from "./fixtures/comparison";
import {
  getCompetitorProfiles,
  getCompetitorSessions,
  removeCompetitorProfile,
  clearCompetitors,
} from "./fixtures/competitors";
import {
  buildCaptureRuns,
  buildCaptureExecutors,
  buildCaptureTasks,
} from "./fixtures/capture";
import {
  getBrowserSessionConnections,
  getBrowserSessionDevices,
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

function snapshotImageUrl(profileType) {
  const map = {
    compass_live_dashboard: "/demo-snapshots/live-dashboard.svg",
    qianchuan_dashboard: "/demo-snapshots/qianchuan-dashboard.svg",
    qianchuan_material: "/demo-snapshots/materials-page.svg",
  };
  return map[profileType] || "/demo-snapshots/live-dashboard.svg";
}

function buildSnapshots(sheetId, roomName, accountName, firstSnapshotId) {
  const profiles = ["compass_live_dashboard", "qianchuan_dashboard", "qianchuan_material"];
  return Array.from({ length: 3 }, (_, i) => {
    const profileType = profiles[i % 3];
    return {
      id: firstSnapshotId ? Number(firstSnapshotId) + i : 10000 + sheetId + i,
      sheetId,
      roomName,
      accountName,
      profileType,
      ocrStatus: ["recognized", "recognized", "pending"][i % 3],
      capturedAt: new Date(Date.now() - i * 3600000).toISOString(),
      imageUrl: snapshotImageUrl(profileType),
    };
  });
}

function handleSchedule(method, pathname, searchParams, body) {
  if (method === "GET" && pathname === "/api/schedules/rooms") {
    return ok(ROOMS);
  }
  if (method === "GET" && pathname === "/api/schedules/streamers") {
    return ok(STREAMERS);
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
        projectionType: "live",
        status: "pending",
        code: "PROJECTION_PENDING",
        generation: 1,
        attemptCount: 0,
      },
      {
        businessDate: getToday(),
        projectionType: "qianchuan",
        status: "failed",
        code: "PROJECTION_FAILED",
        generation: 1,
        attemptCount: 1,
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

function handleLiveDataSheet(method, pathname, searchParams, body) {
  if (method === "GET" && pathname === "/api/live-data-sheets") {
    const date = searchParams.get("date") || getToday();
    return ok({ businessDate: date, sheets: getLiveDataSheets(date), issues: [] });
  }
  if (method === "POST" && pathname === "/api/live-data-sheets") {
    const date = body.businessDate || getToday();
    const sheet = addLiveDataSheet(date, body);
    return ok(sheet);
  }
  if (method === "GET" && /^\/api\/live-data-sheets\/\d+$/.test(pathname)) {
    const id = pathname.split("/").pop();
    const sheet =
      findLiveDataSheet(id) ||
      getLiveDataSheets(getToday()).find((item) => String(item.id) === id);
    if (!sheet) return notFound();
    return ok(sheet);
  }
  if (method === "PUT" && /^\/api\/live-data-sheets\/\d+$/.test(pathname)) {
    const id = pathname.split("/").pop();
    const updated = updateLiveDataSheet(id, body);
    if (!updated) return notFound();
    return ok(updated);
  }
  if (method === "DELETE" && /^\/api\/live-data-sheets\/\d+$/.test(pathname)) {
    const id = pathname.split("/").pop();
    const removed = removeLiveDataSheet(id);
    if (!removed) return notFound();
    return ok({ ...removed, deleted: true });
  }
  if (method === "POST" && /^\/api\/live-data-sheets\/\d+\/upload$/.test(pathname)) {
    const id = pathname.split("/")[3];
    const sheet = findLiveDataSheet(id);
    updateLiveDataSheet(id, {
      status: "processing",
      currentSnapshotId: Number(id) + 10000,
    });
    setTimeout(() => {
      // demo 模式下保留原有成功指标，只把状态改为待确认
      updateLiveDataSheet(id, {
        status: "needs_review",
        rawMetrics: sheet?.rawMetrics || {},
        normalizedMetrics: sheet?.normalizedMetrics || {},
        calculatedMetrics: sheet?.calculatedMetrics || {},
        finalMetrics: sheet?.finalMetrics || {},
      });
    }, 1500);
    return ok({ success: true });
  }
  if (method === "POST" && /^\/api\/live-data-sheets\/\d+\/confirm$/.test(pathname)) {
    const id = pathname.split("/")[3];
    updateLiveDataSheet(id, { status: "completed", finalMetrics: { ...(body.manualOverrides || {}) } });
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
      manualOverrides: {},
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
  if (method === "GET" && /^\/api\/live-data-sheets\/\d+\/snapshots$/.test(pathname)) {
    const id = Number(pathname.split("/")[3]);
    const sheet = findLiveDataSheet(id);
    return ok({ snapshots: buildSnapshots(id, sheet?.roomName, sheet?.accountName) });
  }
  if (method === "PATCH" && /^\/api\/live-data-sheets\/\d+\/current-snapshot$/.test(pathname)) {
    const id = pathname.split("/")[3];
    updateLiveDataSheet(id, { currentSnapshotId: body.snapshotId });
    return ok({ success: true });
  }
  if (method === "POST" && /^\/api\/live-data-sheets\/\d+\/snapshots\/\d+\/ocr$/.test(pathname)) {
    return ok({ success: true });
  }
  return null;
}

function handleQianchuanDataSheet(method, pathname, searchParams, body) {
  if (method === "GET" && pathname === "/api/qianchuan-data-sheets") {
    const date = searchParams.get("date") || getToday();
    return ok({ businessDate: date, sheets: getQianchuanDataSheets(date), issues: [] });
  }
  if (method === "POST" && pathname === "/api/qianchuan-data-sheets") {
    const date = body.businessDate || getToday();
    const sheet = addQianchuanDataSheet(date, body);
    return ok(sheet);
  }
  if (method === "GET" && /^\/api\/qianchuan-data-sheets\/\d+\/dashboard-captures$/.test(pathname)) {
    return ok([]);
  }
  if (method === "GET" && /^\/api\/qianchuan-data-sheets\/\d+\/snapshots$/.test(pathname)) {
    const id = Number(pathname.split("/")[3]);
    const sheet =
      findQianchuanDataSheet(id) ||
      getQianchuanDataSheets(getToday()).find((item) => Number(item.id) === id);
    if (!sheet) return notFound();
    return ok({
      snapshots: buildSnapshots(
        id,
        sheet.roomName,
        sheet.accountName,
        sheet.currentSnapshotId
      ),
    });
  }
  if (method === "PATCH" && /^\/api\/qianchuan-data-sheets\/\d+\/current-snapshot$/.test(pathname)) {
    const id = pathname.split("/")[3];
    updateQianchuanDataSheet(id, { currentSnapshotId: body.snapshotId });
    return ok({ success: true });
  }
  if (method === "POST" && /^\/api\/qianchuan-data-sheets\/\d+\/snapshots\/\d+\/ocr$/.test(pathname)) {
    return ok({ success: true });
  }
  if (method === "GET" && /^\/api\/qianchuan-data-sheets\/\d+$/.test(pathname)) {
    const id = pathname.split("/").pop();
    const sheet =
      findQianchuanDataSheet(id) ||
      getQianchuanDataSheets(getToday()).find((item) => String(item.id) === id);
    if (!sheet) return notFound();
    return ok(sheet);
  }
  if (method === "PUT" && /^\/api\/qianchuan-data-sheets\/\d+$/.test(pathname)) {
    const id = pathname.split("/").pop();
    const updated = updateQianchuanDataSheet(id, body);
    if (!updated) return notFound();
    return ok(updated);
  }
  if (method === "DELETE" && /^\/api\/qianchuan-data-sheets\/\d+$/.test(pathname)) {
    const id = pathname.split("/").pop();
    const removed = removeQianchuanDataSheet(id);
    if (!removed) return notFound();
    return ok({ ...removed, deleted: true });
  }
  if (method === "POST" && /^\/api\/qianchuan-data-sheets\/\d+\/upload$/.test(pathname)) {
    const id = pathname.split("/")[3];
    updateQianchuanDataSheet(id, { status: "needs_review" });
    return ok({ success: true });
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
  if (method === "PATCH" && /^\/api\/qianchuan-data-sheets\/\d+\/context$/.test(pathname)) {
    const id = pathname.split("/")[3];
    updateQianchuanDataSheet(id, body);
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

function handleComparison(method, pathname, searchParams, body) {
  if (method === "POST" && pathname === "/api/live-comparison/interpret") {
    const { template, params } = body || {};
    return ok(buildComparisonData(template || "daily", params || {}));
  }
  if (method === "GET" && /^\/api\/live-comparison\/hosts\/[^/]+\/sessions$/.test(pathname)) {
    const hostName = decodeURIComponent(pathname.split("/").pop());
    const startDate = searchParams.get("startDate");
    const endDate = searchParams.get("endDate");
    return ok(buildHostSessions(hostName, { startDate, endDate }));
  }
  return null;
}

function handleCompetitors(method, pathname) {
  if (method === "GET" && pathname === "/api/competitors/profiles") {
    return ok(getCompetitorProfiles());
  }
  if (method === "GET" && pathname === "/api/competitors/sessions") {
    return ok(getCompetitorSessions());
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
      douyinAccountId: "enterprise-demo-101",
      targetKind: "enterprise",
      name: "智能家居严选",
      collectionSessionId: 11,
      collectionSessionLabel: "水泵抖店",
      platformCategoryPath,
    },
    {
      id: 102,
      douyinAccountId: "居家好物研究所",
      targetKind: "creator",
      collectionSessionId: 11,
      collectionSessionLabel: "水泵抖店",
      platformCategoryPath,
      analysisSegment: "水泵竞品",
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

function handleBrowserSessions(method, pathname, searchParams) {
  if (method === "GET" && pathname === "/api/browser-sessions/devices") {
    return ok(getBrowserSessionDevices());
  }
  if (method === "GET" && pathname === "/api/browser-sessions/connections") {
    return ok(getBrowserSessionConnections());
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

export function handleRequest(method, path, body) {
  const { pathname, searchParams } = parseUrl(path);

  const handlers = [
    handleStreamer,
    handleSchedule,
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
