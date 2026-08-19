import { ROOMS, STREAMERS } from "./common";

function metric(label, kind, value) {
  return { label, kind, value };
}

function metricsFor(source, offset) {
  if (source === "qianchuan") {
    const gmv = 4200 + offset * 900;
    const spend = 760 + offset * 120;
    const exposure = 32000 + offset * 4000;
    return {
      qianchuanGmv: metric("整体成交金额", "currency", gmv),
      qianchuanSpend: metric("整体消耗", "currency", spend),
      qianchuanPaymentRoi: metric("支付 ROI", "multiple", Number((gmv / spend).toFixed(2))),
      qianchuanCostPerThousandExposure: metric("千次曝光成本", "currency", Number((spend / exposure * 1000).toFixed(2))),
      qianchuanViewers: metric("直播间整体观看人数", "counter", 4800 + offset * 650),
      qianchuanOnlineViewers: metric("下播/接播前在线人数", "counter", 86 + offset * 14),
    };
  }
  const revenue = 5600 + offset * 1200;
  const refund = 220 + offset * 40;
  return {
    liveRevenue: metric("直播间成交金额", "currency", revenue),
    netRevenue: metric("净成交金额", "currency", revenue - refund),
    dealPeople: metric("成交人数", "counter", 96 + offset * 13),
    cumulativeViewers: metric("累计观看人数", "counter", 6200 + offset * 800),
    exposureCount: metric("曝光次数", "counter", 29000 + offset * 4300),
    onlineViewers: metric("下播/接播前在线人数", "counter", 118 + offset * 17),
  };
}

function sheet({ source, id, businessDate, room, accountName, streamer, startMinute, endMinute, predecessorSheetId = null, offset }) {
  return {
    source,
    sourceSheetId: id,
    scheduleEntryId: id + 1000,
    businessDate,
    roomId: room.slotIndex,
    roomName: room.name,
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

export function buildDemoComparisonChains({ source, roomId, streamerId = null }) {
  const room = ROOMS.find((item) => Number(item.slotIndex) === Number(roomId)) || ROOMS[1];
  const date = new Date().toISOString().slice(0, 10);
  const selected = STREAMERS.filter((item) => item.isActive);
  const first = selected.find((item) => !streamerId || Number(item.id) === Number(streamerId)) || selected[0];
  const second = streamerId ? null : selected.find((item) => item.id !== first.id) || null;
  const firstSession = session(source, {
    id: 1,
    businessDate: date,
    room,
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
    accountName: "大号",
    startMinute: 600,
    endMinute: sessions[sessions.length - 1].endMinute,
    metrics: metricsFor(source, 1),
    coverage: { included: sessions.length, pending: 0, needs_review: 0, missing_source: 0, identity_unresolved: 0 },
    hostSessions: sessions,
  };
  return {
    source,
    startDate: date,
    endDate: date,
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
        accountName: "大号",
        roomId: room.slotIndex,
        roomName: room.name,
        chainCount: 1,
        durationMinutes: chain.endMinute - chain.startMinute,
        coverage: chain.coverage,
        metrics: chain.metrics,
      }],
    },
    accounts: [{ accountName: "大号", roomId: room.slotIndex, roomName: room.name, dates: [{ businessDate: date, chains: [chain] }] }],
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
