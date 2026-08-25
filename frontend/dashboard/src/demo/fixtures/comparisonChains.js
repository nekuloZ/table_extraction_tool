import { ROOMS, STREAMERS } from "./common";

function metric(label, kind, value) {
  return { label, kind, value };
}

function formatDate(date) {
  return date.toISOString().slice(0, 10);
}

function parseDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return formatDate(date) === value ? date : null;
}

function addDays(date, days) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function resolveDemoRange({ startDate, endDate }) {
  const fallback = new Date();
  const start = parseDate(startDate) || fallback;
  const end = parseDate(endDate) || start;
  const safeEnd = end < start ? start : end;
  const dayCount = Math.floor((safeEnd - start) / 86_400_000) + 1;
  return {
    startDate: formatDate(start),
    endDate: formatDate(safeEnd),
    baselineStartDate: formatDate(addDays(start, -dayCount)),
    baselineEndDate: formatDate(addDays(safeEnd, -dayCount)),
  };
}

function metricsFor(source, offset) {
  if (source === "qianchuan") {
    const gmv = 4200 + offset * 900;
    const spend = 760 + offset * 120;
    const exposure = 32000 + offset * 4000;
    const viewers = 4800 + offset * 650;
    const orders = 190 + offset * 24;
    const refund = 175 + offset * 22;
    return {
      qianchuanGmv: metric("整体成交金额", "currency", gmv),
      qianchuanSpend: metric("整体消耗", "currency", spend),
      qianchuanPaymentRoi: metric("支付 ROI", "ratio", Number((gmv / spend).toFixed(2))),
      qianchuanNetRevenueRoi: metric("净成交 ROI", "ratio", Number(((gmv - refund) / spend).toFixed(2))),
      qianchuanTotalDealOrders: metric("整体成交订单", "counter", orders),
      qianchuanNetDealOrders: metric("净成交订单", "counter", orders - 12),
      qianchuanCostPerThousandExposure: metric("千次曝光成本", "currency", Number((spend / exposure * 1000).toFixed(2))),
      qianchuanExposureCount: metric("曝光次数", "counter", exposure),
      qianchuanViewers: metric("直播间整体观看人数", "counter", viewers),
      qianchuanExposureViewRate: metric("曝光观看率", "percent", Number((viewers / exposure * 100).toFixed(2))),
      qianchuanViewConversionRate: metric("观看成交转化率", "percent", Number((orders / viewers * 100).toFixed(2))),
      qianchuanLiveRefundAmount: metric("直播间退款金额", "currency", refund),
      qianchuanLiveRefundRate: metric("直播间退款率", "percent", Number((refund / gmv * 100).toFixed(2))),
      qianchuanOnlineViewers: metric("下播/接播前在线人数", "counter", 86 + offset * 14),
    };
  }
  const revenue = 5600 + offset * 1200;
  const refund = 220 + offset * 40;
  const viewers = 6200 + offset * 800;
  const exposure = 29000 + offset * 4300;
  const people = 96 + offset * 13;
  return {
    liveRevenue: metric("直播间成交金额", "currency", revenue),
    netRevenue: metric("净成交金额", "currency", revenue - refund),
    dealPeople: metric("成交人数", "counter", people),
    dealItems: metric("成交件数", "counter", people + 47),
    refundAmount: metric("退款金额", "currency", refund),
    cumulativeViewers: metric("累计观看人数", "counter", viewers),
    exposureCount: metric("曝光次数", "counter", exposure),
    exposureEntryRate: metric("曝光进入率", "percent", Number((viewers / exposure * 100).toFixed(2))),
    viewConversionRate: metric("观看成交率", "percent", Number((people / viewers * 100).toFixed(2))),
    returnRate: metric("退款率", "percent", Number((refund / revenue * 100).toFixed(2))),
    hourlyGmv: metric("每小时 GMV", "currency", Number((revenue / 6).toFixed(2))),
    hourlyNetRevenue: metric("每小时净成交", "currency", Number(((revenue - refund) / 6).toFixed(2))),
    onlineViewers: metric("下播/接播前在线人数", "counter", 118 + offset * 17),
  };
}

function sheet({ source, id, businessDate, room, accountId, accountName, streamer, startMinute, endMinute, predecessorSheetId = null, offset }) {
  return {
    source,
    sourceSheetId: id,
    scheduleEntryId: id + 1000,
    businessDate,
    roomId: room.slotIndex,
    roomName: room.name,
    accountId,
    accountName,
    hostName: streamer.name,
    streamerId: streamer.id,
    startMinute,
    endMinute,
    predecessorSheetId,
    status: "completed",
    coverageStatus: "included",
    metrics: metricsFor(source, offset),
  };
}

function metricComparisons(currentMetrics, baselineMetrics) {
  return Object.fromEntries(Object.entries(currentMetrics).map(([key, metricValue]) => {
    const currentValue = metricValue?.value;
    const baselineValue = baselineMetrics?.[key]?.value;
    const delta = Number.isFinite(currentValue) && Number.isFinite(baselineValue)
      ? currentValue - baselineValue
      : null;
    return [key, {
      currentValue,
      baselineValue,
      delta,
      changeRate: Number.isFinite(delta) && baselineValue !== 0 ? delta / baselineValue : null,
    }];
  }));
}

function session(source, values) {
  const sheets = [sheet({ source, ...values })];
  return {
    hostSessionId: `demo:${source}:${values.streamer.id}:${values.startMinute}`,
    streamerId: values.streamer.id,
    hostName: values.streamer.name,
    identityStatus: "resolved",
    startMinute: values.startMinute,
    endMinute: values.endMinute,
    metrics: metricsFor(source, values.offset),
    sheets,
  };
}

export function buildDemoComparisonChains({ source, roomId, streamerId = null, startDate, endDate }) {
  const room = ROOMS.find((item) => Number(item.slotIndex) === Number(roomId)) || ROOMS[1];
  const accountId = room.slotIndex * 100 + 1;
  const range = resolveDemoRange({ startDate, endDate });
  const date = range.endDate;
  const selected = STREAMERS.filter((item) => item.isActive);
  const first = selected.find((item) => !streamerId || Number(item.id) === Number(streamerId)) || selected[0];
  const second = streamerId ? null : selected.find((item) => item.id !== first.id) || null;
  const firstSession = session(source, {
    id: 1,
    businessDate: date,
    room,
    accountId,
    accountName: "大号",
    streamer: first,
    startMinute: 600,
    endMinute: 780,
    offset: 0,
  });
  const sessions = [firstSession];
  if (second) {
    sessions.push(session(source, {
      id: 2,
      businessDate: date,
      room,
      accountId,
      accountName: "大号",
      streamer: second,
      startMinute: 780,
      endMinute: 960,
      predecessorSheetId: source === "live" ? firstSession.sheets[0].sourceSheetId : null,
      offset: 1,
    }));
  }
  const chain = {
    chainId: `demo:${source}:${room.slotIndex}:${date}:600`,
    source,
    businessDate: date,
    roomId: room.slotIndex,
    roomName: room.name,
    accountId,
    accountName: "大号",
    startMinute: 600,
    endMinute: sessions[sessions.length - 1].endMinute,
    topologyStatus: "confirmed",
    timeEvidenceStatus: "verified",
    timeEvidenceSource: "recorded_data_sheet",
    metrics: metricsFor(source, 1),
    coverage: { included: sessions.length, pending: 0, needs_review: 0, missing_source: 0, identity_unresolved: 0 },
    hostSessions: sessions,
  };
  return {
    source,
    startDate: range.startDate,
    endDate: range.endDate,
    roomId: room.slotIndex,
    streamerId: streamerId ? Number(streamerId) : null,
    coverage: chain.coverage,
    summary: {
      roomTotal: {
        roomId: room.slotIndex,
        roomName: room.name,
        chainCount: 1,
        durationMinutes: chain.endMinute - chain.startMinute,
        coverage: chain.coverage,
        metrics: chain.metrics,
      },
      accountTotals: [{
        accountId,
        accountName: "大号",
        roomId: room.slotIndex,
        roomName: room.name,
        chainCount: 1,
        durationMinutes: chain.endMinute - chain.startMinute,
        coverage: chain.coverage,
        metrics: chain.metrics,
      }],
    },
    baseline: {
      source,
      startDate: range.baselineStartDate,
      endDate: range.baselineEndDate,
      roomId: room.slotIndex,
      coverage: chain.coverage,
      summary: {
        roomTotal: { roomId: room.slotIndex, roomName: room.name, chainCount: 1, durationMinutes: chain.endMinute - chain.startMinute, coverage: chain.coverage, metrics: metricsFor(source, 0) },
        accountTotals: [{ accountId, accountName: "大号", roomId: room.slotIndex, roomName: room.name, chainCount: 1, durationMinutes: chain.endMinute - chain.startMinute, coverage: chain.coverage, metrics: metricsFor(source, 0) }],
      },
      accounts: [],
    },
    comparisonAvailability: { status: "available", reason: "" },
    comparison: {
      roomTotal: { metrics: metricComparisons(chain.metrics, metricsFor(source, 0)) },
      accountTotals: [{ accountId, accountName: "大号", availability: "available", metrics: metricComparisons(chain.metrics, metricsFor(source, 0)) }],
    },
    accounts: [{ accountId, accountName: "大号", roomId: room.slotIndex, roomName: room.name, dates: [{ businessDate: date, chains: [chain] }] }],
  };
}

export function buildDemoStreamerComparisonOverview({
  source,
  roomId,
  focusStreamerId = null,
  streamerIds = [],
}) {
  const chainsData = buildDemoComparisonChains({ source, roomId });
  const chain = chainsData.accounts[0]?.dates[0]?.chains[0];
  const profiles = (chain?.hostSessions || []).map((hostSession) => ({
    streamerId: hostSession.streamerId,
    name: hostSession.hostName,
    sessionCount: 1,
    durationMinutes: hostSession.endMinute - hostSession.startMinute,
    latestBusinessDate: chain.businessDate,
    coverage: { included: hostSession.sheets.length, pending: 0, needs_review: 0, missing_source: 0, identity_unresolved: 0 },
    metrics: hostSession.metrics,
    sessions: [hostSession],
  }));
  const byId = new Map(profiles.map((profile) => [profile.streamerId, profile]));
  const focusId = Number(focusStreamerId) || profiles[0]?.streamerId || null;
  const focusedProfile = byId.get(focusId) || profiles[0] || null;
  const selectedIds = [...new Set(streamerIds.map(Number).filter((id) => byId.has(id)))];
  if (focusedProfile && !selectedIds.includes(focusedProfile.streamerId)) {
    selectedIds.unshift(focusedProfile.streamerId);
  }
  const selectedProfiles = (selectedIds.length ? selectedIds : [focusedProfile?.streamerId])
    .filter(Boolean)
    .map((id) => byId.get(id));
  const history = (focusedProfile?.sessions || []).map((hostSession) => ({
    ...hostSession,
    businessDate: chain.businessDate,
    accountName: chain.accountName,
    roomId: chain.roomId,
    roomName: chain.roomName,
    durationMinutes: hostSession.endMinute - hostSession.startMinute,
    sourceSheetIds: hostSession.sheets.map((sheet) => sheet.sourceSheetId),
    scheduleEntryIds: hostSession.sheets.map((sheet) => sheet.scheduleEntryId),
    coverage: { included: hostSession.sheets.length, pending: 0, needs_review: 0, missing_source: 0, identity_unresolved: 0 },
    chain: {
      chainId: chain.chainId,
      topologyStatus: "confirmed",
      startMinute: chain.startMinute,
      endMinute: chain.endMinute,
      hostSessions: chain.hostSessions.map((session) => ({
        hostSessionId: session.hostSessionId,
        streamerId: session.streamerId,
        hostName: session.hostName,
        identityStatus: session.identityStatus,
        startMinute: session.startMinute,
        endMinute: session.endMinute,
        sheetCount: session.sheets.length,
      })),
    },
  }));

  return {
    source,
    scope: {
      startDate: chainsData.startDate,
      endDate: chainsData.endDate,
      roomId: chainsData.roomId,
      accountName: null,
    },
    coverage: chain.coverage,
    identityUnresolvedCount: 0,
    accounts: [chain.accountName],
    roster: profiles.map(({ sessions, metrics, ...profile }) => profile),
    selectedProfiles,
    focusedProfile,
    history,
  };
}
