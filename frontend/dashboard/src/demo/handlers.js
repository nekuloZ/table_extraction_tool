import { ROOMS, STREAMERS, OPERATORS, getToday } from "./fixtures/common";
import {
  getScheduleEntries,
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
} from "./fixtures/liveDataSheets";
import {
  getQianchuanDataSheets,
  setQianchuanDataSheets,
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

function buildSnapshots(sheetId, roomName, accountName, firstSnapshotId) {
  return Array.from({ length: 3 }, (_, i) => ({
    id: firstSnapshotId ? Number(firstSnapshotId) + i : 10000 + sheetId + i,
    sheetId,
    roomName,
    accountName,
    profileType: ["compass_live_dashboard", "qianchuan_dashboard", "qianchuan_material"][i % 3],
    ocrStatus: ["recognized", "recognized", "pending"][i % 3],
    capturedAt: new Date(Date.now() - i * 3600000).toISOString(),
    imageUrl: "",
  }));
}

function handleSchedule(method, pathname, searchParams, body) {
  if (method === "GET" && pathname === "/api/schedules/rooms") {
    return ok(ROOMS);
  }
  if (method === "GET" && pathname === "/api/schedules/streamers") {
    return ok(STREAMERS);
  }
  if (method === "GET" && pathname === "/api/schedules/operators") {
    return ok(OPERATORS);
  }
  if (method === "GET" && pathname === "/api/schedules/week") {
    const start = searchParams.get("start");
    const room = searchParams.get("room");
    const entries = getScheduleEntries(start, room);
    return ok(entries);
  }
  if (method === "PUT" && pathname.startsWith("/api/schedules/rooms/")) {
    const slot = pathname.split("/").pop();
    const room = ROOMS.find((r) => String(r.slotIndex) === slot);
    if (!room) return notFound();
    if (body.name) room.name = body.name;
    if (body.larkChatId !== undefined) room.larkChatId = body.larkChatId;
    return ok(room);
  }
  if (method === "POST" && pathname === "/api/schedules") {
    const created = addScheduleEntry(body);
    return ok(created);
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
  if (method === "POST" && pathname === "/api/schedules/share-day") {
    return ok({ sent: true });
  }
  if (method === "POST" && pathname === "/api/schedules/import") {
    return ok({ imported: 0 });
  }
  return null;
}

function handleStreamer(method, pathname, body) {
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
  if (method === "GET" && /^\/api\/live-data-sheets\/\d+$/.test(pathname)) {
    const id = pathname.split("/").pop();
    const sheet =
      findLiveDataSheet(id) ||
      getLiveDataSheets(getToday()).find((item) => String(item.id) === id);
    if (!sheet) return notFound();
    return ok(sheet);
  }
  if (method === "POST" && /^\/api\/live-data-sheets\/\d+\/upload$/.test(pathname)) {
    const id = pathname.split("/")[3];
    updateLiveDataSheet(id, {
      status: "processing",
      currentSnapshotId: Number(id) + 10000,
    });
    setTimeout(() => {
      updateLiveDataSheet(id, {
        status: "needs_review",
        rawMetrics: { liveRevenue: 5000, dealPeople: 50, viewers: 5000 },
        normalizedMetrics: { liveRevenue: 5000, dealPeople: 50, viewers: 5000 },
        calculatedMetrics: { liveRevenue: 5000, dealPeople: 50, viewers: 5000 },
        finalMetrics: { liveRevenue: 5000, dealPeople: 50, viewers: 5000 },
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

function handleQianchuanMaterials(method, pathname, searchParams) {
  if (method === "GET" && pathname === "/api/qianchuan-materials/assets") {
    const analysis = getMaterialsAnalysis();
    return ok(analysis);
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

function handleBrowserSessions(method, pathname) {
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
  return null;
}

export function handleRequest(method, path, body) {
  const { pathname, searchParams } = parseUrl(path);

  const handlers = [
    handleSchedule,
    handleStreamer,
    handleLiveDataSheet,
    handleQianchuanDataSheet,
    handleQianchuanMaterials,
    handleQianchuanPlans,
    handleComparison,
    handleCompetitors,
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
