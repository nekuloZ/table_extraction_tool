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
    const paidAmount = gmv - 96;
    const netRevenue = gmv - refund;
    const netPaidAmount = paidAmount - refund;
    const productExposure = 8600 + offset * 920;
    const productClicks = 1160 + offset * 130;
    const newFans = 182 + offset * 18;
    const comments = 356 + offset * 41;
    const shares = 64 + offset * 8;
    const tips = 19 + offset * 3;
    return {
      qianchuanGmv: metric("整体成交金额", "currency", gmv),
      qianchuanTotalPaidAmount: metric("用户实际支付金额", "currency", paidAmount),
      qianchuanNetRevenue: metric("净成交金额", "currency", netRevenue),
      qianchuanNetPaidAmount: metric("用户实际支付净成交金额", "currency", netPaidAmount),
      qianchuanSpend: metric("整体消耗", "currency", spend),
      qianchuanPaymentRoi: metric("支付 ROI", "ratio", Number((gmv / spend).toFixed(2))),
      qianchuanNetRevenueRoi: metric("净成交 ROI", "ratio", Number((netRevenue / spend).toFixed(2))),
      qianchuanTotalDealOrders: metric("整体成交订单", "counter", orders),
      qianchuanNetDealOrders: metric("净成交订单", "counter", orders - 12),
      qianchuanRefundAmount1h: metric("1 小时内退款金额", "currency", Math.round(refund * 0.38)),
      qianchuanCouponAmount: metric("券补贴", "currency", 126 + offset * 15),
      qianchuanPlatformSubsidy: metric("平台补贴", "currency", 84 + offset * 11),
      qianchuanPreSaleEstimate: metric("预售预估", "currency", 238 + offset * 26),
      qianchuanCostPerThousandExposure: metric("千次曝光成本", "currency", Number((spend / exposure * 1000).toFixed(2))),
      qianchuanExposureCount: metric("曝光次数", "counter", exposure),
      qianchuanViewers: metric("直播间整体观看人数", "counter", viewers),
      qianchuanProductExposure: metric("商品曝光次数", "counter", productExposure),
      qianchuanProductClicks: metric("商品点击次数", "counter", productClicks),
      qianchuanNewFans: metric("新增粉丝数", "counter", newFans),
      qianchuanComments: metric("评论次数", "counter", comments),
      qianchuanShares: metric("分享次数", "counter", shares),
      qianchuanTips: metric("打赏次数", "counter", tips),
      qianchuanExposureViewRate: metric("曝光观看率", "percent", Number((viewers / exposure * 100).toFixed(2))),
      qianchuanViewConversionRate: metric("观看成交转化率", "percent", Number((orders / viewers * 100).toFixed(2))),
      qianchuanProductClickRate: metric("商品点击率", "percent", Number((productClicks / productExposure * 100).toFixed(2))),
      qianchuanFanConversionRate: metric("粉丝转化率", "percent", Number((newFans / viewers * 100).toFixed(2))),
      qianchuanShareRate: metric("分享率", "percent", Number((shares / viewers * 100).toFixed(2))),
      qianchuanLiveRefundAmount: metric("直播间退款金额", "currency", refund),
      qianchuanLiveRefundRate: metric("直播间退款率", "percent", Number((refund / gmv * 100).toFixed(2))),
      qianchuanGpm: metric("千次观看成交金额", "currency", Number((gmv / viewers * 1000).toFixed(2))),
      qianchuanAverageOrderValue: metric("整体成交客单价", "currency", Number((gmv / orders).toFixed(2))),
      qianchuanNetAverageOrderValue: metric("净成交客单价", "currency", Number((netRevenue / (orders - 12)).toFixed(2))),
      qianchuanTotalOrderCost: metric("整体成交订单成本", "currency", Number((spend / orders).toFixed(2))),
      qianchuanNetOrderCost: metric("净成交订单成本", "currency", Number((spend / (orders - 12)).toFixed(2))),
      qianchuanRefundRate1h: metric("1 小时内退款率", "percent", Number((refund * 0.38 / gmv * 100).toFixed(2))),
      qianchuanHourlyGmv: metric("每小时整体成交金额", "currency", Number((gmv / 6).toFixed(2))),
      qianchuanHourlyNetRevenue: metric("每小时净成交金额", "currency", Number((netRevenue / 6).toFixed(2))),
      qianchuanHourlySpend: metric("每小时消耗", "currency", Number((spend / 6).toFixed(2))),
      qianchuanHourlyExposure: metric("每小时曝光", "counter", Number((exposure / 6).toFixed(0))),
      qianchuanHourlyViewers: metric("每小时观看", "counter", Number((viewers / 6).toFixed(0))),
      qianchuanHourlyOrders: metric("每小时整体成交订单数", "counter", Number((orders / 6).toFixed(1))),
      qianchuanHourlyNetOrders: metric("每小时净成交订单数", "counter", Number(((orders - 12) / 6).toFixed(1))),
      qianchuanOnlineViewers: metric("下播/接播前在线人数", "counter", 86 + offset * 14),
    };
  }
  const revenue = 5600 + offset * 1200;
  const refund = 220 + offset * 40;
  const viewers = 6200 + offset * 800;
  const exposure = 29000 + offset * 4300;
  const people = 96 + offset * 13;
  const spend = 860 + offset * 130;
  const items = people + 47;
  const netRevenue = revenue - refund;
  return {
    liveRevenue: metric("直播间成交金额", "currency", revenue),
    netRevenue: metric("净成交金额", "currency", revenue - refund),
    dealPeople: metric("成交人数", "counter", people),
    dealItems: metric("成交件数", "counter", items),
    refundAmount: metric("退款金额", "currency", refund),
    cumulativeViewers: metric("累计观看人数", "counter", viewers),
    exposureCount: metric("曝光次数", "counter", exposure),
    exposureEntryRate: metric("曝光进入率", "percent", Number((viewers / exposure * 100).toFixed(2))),
    viewConversionRate: metric("观看成交率", "percent", Number((people / viewers * 100).toFixed(2))),
    returnRate: metric("退款率", "percent", Number((refund / revenue * 100).toFixed(2))),
    qianchuanSpend: metric("投放消耗", "currency", spend),
    paymentRoi: metric("整体支付 ROI", "ratio", Number((revenue / spend).toFixed(2))),
    netRevenueRoi: metric("净成交 ROI", "ratio", Number((netRevenue / spend).toFixed(2))),
    costPerThousandExposure: metric("千次曝光成本", "currency", Number((spend / exposure * 1000).toFixed(2))),
    revenuePerThousandViews: metric("千次观看成交金额", "currency", Number((revenue / viewers * 1000).toFixed(2))),
    gmvAverageOrderValue: metric("GMV 客单价", "currency", Number((revenue / people).toFixed(2))),
    averageOrderValue: metric("净成交客单价", "currency", Number((netRevenue / people).toFixed(2))),
    hourlyExposure: metric("每小时曝光", "counter", Number((exposure / 6).toFixed(0))),
    hourlyViewers: metric("每小时观看", "counter", Number((viewers / 6).toFixed(0))),
    hourlyOrders: metric("每小时订单", "counter", Number((items / 6).toFixed(1))),
    hourlyOrderPeople: metric("每小时订单人数", "counter", Number((people / 6).toFixed(1))),
    hourlyGmv: metric("每小时 GMV", "currency", Number((revenue / 6).toFixed(2))),
    hourlyNetRevenue: metric("每小时净成交", "currency", Number((netRevenue / 6).toFixed(2))),
    hourlySpend: metric("每小时消耗", "currency", Number((spend / 6).toFixed(2))),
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
      changeRate: Number.isFinite(delta) && baselineValue !== 0 ? delta / Math.abs(baselineValue) * 100 : null,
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
    // The demo exposes one representative chain on the end date, while the
    // summary scope must preserve the requested period for comparison UI.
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
  mode = "inter",
  startDate = null,
  endDate = null,
}) {
  const chainsData = buildDemoComparisonChains({ source, roomId, startDate, endDate });
  const chain = chainsData.accounts[0]?.dates[0]?.chains[0];
  const currentBusinessDate = chain?.businessDate || new Date().toISOString().slice(0, 10);
  const currentStartDate = startDate || currentBusinessDate;
  const currentEndDate = endDate || currentBusinessDate;
  const dayCount = Math.floor((Date.parse(`${currentEndDate}T00:00:00Z`) - Date.parse(`${currentStartDate}T00:00:00Z`)) / 86_400_000) + 1;
  const baselineEndDate = new Date(Date.parse(`${currentStartDate}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const baselineStartDate = new Date(Date.parse(`${baselineEndDate}T00:00:00Z`) - (dayCount - 1) * 86_400_000).toISOString().slice(0, 10);
  const coverage = { included: 1, pending: 0, needs_review: 0, missing_source: 0, identity_unresolved: 0 };
  const accountKey = `room:${chain.roomId}:account:${chain.accountId}`;
  const profiles = (chain?.hostSessions || []).map((hostSession, index) => ({
    streamerId: hostSession.streamerId,
    name: hostSession.hostName,
    sessionCount: 1,
    durationMinutes: hostSession.endMinute - hostSession.startMinute,
    latestBusinessDate: currentBusinessDate,
    coverage: { ...coverage, included: hostSession.sheets.length },
    metrics: hostSession.metrics,
    sessions: [hostSession],
    demoOffset: index,
  }));
  const byId = new Map(profiles.map((profile) => [profile.streamerId, profile]));
  const focusId = Number(focusStreamerId) || profiles[0]?.streamerId || null;
  const focusedProfile = byId.get(focusId) || profiles[0] || null;
  const requestedIds = [...new Set(streamerIds.map(Number).filter((id) => byId.has(id)))];
  const selectedIds = mode === "self"
    ? [requestedIds[0] || focusedProfile?.streamerId].filter(Boolean)
    : requestedIds;
  if (mode !== "self" && focusedProfile && !selectedIds.includes(focusedProfile.streamerId)) {
    selectedIds.unshift(focusedProfile.streamerId);
  }
  const selectedCurrentProfiles = (selectedIds.length ? selectedIds : [focusedProfile?.streamerId])
    .filter(Boolean)
    .map((id) => byId.get(id));
  const selectedProfiles = mode === "self"
    ? selectedCurrentProfiles.map((currentProfile) => {
      const baselineMetrics = metricsFor(source, currentProfile.demoOffset - 1);
      return {
        ...currentProfile,
        baselineSessionCount: currentProfile.sessionCount,
        baselineDurationMinutes: currentProfile.durationMinutes,
        baselineMetrics,
        comparisonMetrics: metricComparisons(currentProfile.metrics, baselineMetrics),
        availability: { status: "available" },
      };
    })
    : selectedCurrentProfiles;
  const historyItem = (profile, period, metrics, businessDate) => {
    const hostSession = profile.sessions[0];
    return {
      ...hostSession,
      historyKey: `${period}:${accountKey}:${hostSession.hostSessionId}`,
      period,
      businessDate,
      accountId: chain.accountId,
      accountKey,
      accountName: chain.accountName,
      roomId: chain.roomId,
      roomName: chain.roomName,
      durationMinutes: hostSession.endMinute - hostSession.startMinute,
      metrics,
      sourceSheetIds: hostSession.sheets.map((sheet) => sheet.sourceSheetId),
      scheduleEntryIds: hostSession.sheets.map((sheet) => sheet.scheduleEntryId),
      evidenceSegments: [
        ...hostSession.sheets.map((sheet) => ({
          sourceSheetId: sheet.sourceSheetId,
          scheduleEntryId: sheet.scheduleEntryId,
          coverageStatus: sheet.coverageStatus,
          source: sheet.source,
          businessDate,
          roomId: chain.roomId,
          roomName: chain.roomName,
          accountId: chain.accountId,
          accountName: chain.accountName,
          startMinute: sheet.startMinute,
          endMinute: sheet.endMinute,
        })),
        ...(profile.demoOffset === 1 ? [{
          sourceSheetId: null,
          scheduleEntryId: null,
          coverageStatus: "missing_source",
          source,
          businessDate,
          roomId: chain.roomId,
          roomName: chain.roomName,
          accountId: chain.accountId,
          accountName: chain.accountName,
          startMinute: hostSession.startMinute,
          endMinute: hostSession.endMinute,
        }] : []),
      ],
      coverage: { ...coverage, included: hostSession.sheets.length },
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
    };
  };
  const history = selectedCurrentProfiles.flatMap((profile) => {
    const current = historyItem(profile, "current", profile.metrics, currentBusinessDate);
    if (mode !== "self") return [current];
    return [
      current,
      historyItem(profile, "baseline", metricsFor(source, profile.demoOffset - 1), baselineEndDate),
    ];
  });
  const breakdownItem = (profile, slot = false) => {
    const baselineMetrics = metricsFor(source, profile.demoOffset - 1);
    const base = {
      streamerId: profile.streamerId,
      name: profile.name,
      sessionCount: profile.sessionCount,
      durationMinutes: profile.durationMinutes,
      metrics: profile.metrics,
      coverage: profile.coverage,
    };
    if (slot) {
      base.slotStartMinute = profile.sessions[0].startMinute;
      base.slotEndMinute = base.slotStartMinute + 120;
      base.alignmentStatus = "slot_start";
    } else {
      base.accountId = chain.accountId;
      base.accountName = chain.accountName;
      base.accountKey = accountKey;
      base.accountFallbackKey = `room:${chain.roomId}:name:${chain.accountName}`;
      base.alignmentStatus = "account_id";
    }
    if (mode === "self") {
      base.baselineSessionCount = profile.sessionCount;
      base.baselineDurationMinutes = profile.durationMinutes;
      base.baselineMetrics = baselineMetrics;
      base.comparisonMetrics = metricComparisons(profile.metrics, baselineMetrics);
      base.availability = { status: "available" };
    }
    return base;
  };

  return {
    mode,
    source,
    scope: {
      startDate: currentStartDate,
      endDate: currentEndDate,
      roomId: chainsData.roomId,
      accountName: null,
    },
    coverage: chain.coverage,
    identityUnresolvedCount: 0,
    accounts: [chain.accountName],
    roster: profiles.map(({ sessions, metrics, demoOffset, ...profile }) => profile),
    selectedProfiles,
    missingSelectedStreamerIds: [],
    currentEmptySelectedStreamerIds: [],
    focusedProfile: mode === "self" ? selectedProfiles[0] || null : focusedProfile,
    comparison: mode === "self" ? {
      kind: "previous_period",
      currentRange: { startDate: currentStartDate, endDate: currentEndDate, dayCount },
      baselineRange: { startDate: baselineStartDate, endDate: baselineEndDate, dayCount },
      availability: { status: "available" },
    } : null,
    breakdowns: {
      accounts: selectedCurrentProfiles.map((profile) => breakdownItem(profile)),
      slots: selectedCurrentProfiles.map((profile) => breakdownItem(profile, true)),
      slotExcluded: mode === "self"
        ? {
          current: { count: 0, reasons: { missing_start_time: 0 } },
          baseline: { count: 0, reasons: { missing_start_time: 0 } },
        }
        : { count: 0, reasons: { missing_start_time: 0 } },
    },
    history,
  };
}

function confirmedAvailability(count) {
  return { status: "confirmed", confirmedSessionCount: count, reason: null };
}

function unavailableAvailability(reason) {
  return { status: "unavailable", confirmedSessionCount: null, reason };
}

function demoRoomCandidates(room) {
  return STREAMERS.filter((streamer) => streamer.isActive && (
    !streamer.roomNames?.length || streamer.roomNames.includes(room.name)
  ));
}

export function buildDemoStreamerAvailability({
  source,
  roomId,
  mode = "inter",
  startDate,
  endDate,
}) {
  const room = ROOMS.find((item) => Number(item.slotIndex) === Number(roomId)) || ROOMS[1];
  const range = resolveDemoRange({ startDate, endDate });
  const candidates = demoRoomCandidates(room);
  const first = candidates[0];
  const second = candidates[1];
  const availabilityByStreamerId = {};

  if (mode === "self") {
    if (first) {
      availabilityByStreamerId[first.id] = {
        streamerId: first.id,
        inter: null,
        self: {
          current: confirmedAvailability(2),
          baseline: confirmedAvailability(2),
          comparisonEligible: true,
        },
      };
    }
    if (second) {
      availabilityByStreamerId[second.id] = {
        streamerId: second.id,
        inter: null,
        self: {
          current: confirmedAvailability(1),
          baseline: { status: "none", confirmedSessionCount: 0, reason: null },
          comparisonEligible: false,
        },
      };
    }
    return {
      scope: {
        roomId: room.slotIndex,
        source,
        mode,
        currentRange: { startDate: range.startDate, endDate: range.endDate },
        baselineRange: { startDate: range.baselineStartDate, endDate: range.baselineEndDate },
      },
      identityUnresolvedCount: 0,
      availabilityByStreamerId,
    };
  }

  if (first) {
    availabilityByStreamerId[first.id] = {
      streamerId: first.id,
      inter: confirmedAvailability(2),
      self: null,
    };
  }
  if (second) {
    availabilityByStreamerId[second.id] = {
      streamerId: second.id,
      inter: source === "qianchuan"
        ? unavailableAvailability("missing_source")
        : confirmedAvailability(1),
      self: null,
    };
  }
  return {
    scope: {
      roomId: room.slotIndex,
      source,
      mode,
      currentRange: { startDate: range.startDate, endDate: range.endDate },
      baselineRange: null,
    },
    identityUnresolvedCount: 0,
    availabilityByStreamerId,
  };
}
