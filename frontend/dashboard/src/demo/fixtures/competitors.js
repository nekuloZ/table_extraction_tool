const COMPETITOR_PROFILES = [
  {
    uid: "comp-complete",
    name: "美妆直播间 A",
    douyinAccountId: "beauty_live_a",
    sourceKeyword: "beauty_live_a",
    profileUrl: "https://example.com/beauty-a",
    manualTags: ["彩妆"],
    avatar: "",
    sessionCount: 4,
    followerCount: 186400,
  },
  {
    uid: "comp-missing-fields",
    name: "达人名称",
    douyinAccountId: "beauty_live_b",
    sourceKeyword: "beauty_live_b",
    profileUrl: "https://example.com/beauty-b",
    manualTags: ["彩妆"],
    avatar: "",
    sessionCount: 1,
    followerCount: 94200,
  },
  {
    uid: "comp-detail-backfill",
    name: "护肤直播间 C",
    douyinAccountId: "skincare_live_c",
    sourceKeyword: "skincare_live_c",
    profileUrl: "https://example.com/skincare-c",
    manualTags: ["护肤"],
    avatar: "",
    sessionCount: 20,
    followerCount: 51300,
  },
  {
    uid: "comp-complete-secondary",
    name: "母婴直播间 D",
    sourceKeyword: "mother_baby_live_d",
    profileUrl: "https://example.com/mother-baby-d",
    manualTags: ["母婴"],
    avatar: "",
    sessionCount: 1,
    followerCount: 28700,
  },
];

const COMPETITOR_SESSIONS = [
  {
    id: "demo-complete-1",
    profileUid: "comp-complete",
    profileName: "美妆直播间 A",
    profileAvatar: "",
    profileUrl: "https://example.com/beauty-a",
    sourceKeyword: "beauty_live_a",
    liveStartedAt: "2026-07-22T12:00:00.000+08:00",
    durationSeconds: 7200,
    exposedViewers: 96800,
    viewers: 42600,
    viewerPeak: 1960,
    averageOnlineUsers: 830,
    transactionUsers: 1840,
  },
  {
    id: "demo-complete-2",
    profileUid: "comp-complete",
    profileName: "美妆直播间 A",
    profileAvatar: "",
    profileUrl: "https://example.com/beauty-a",
    sourceKeyword: "beauty_live_a",
    liveStartedAt: "2026-07-21T12:00:00.000+08:00",
    durationSeconds: 6900,
    exposedViewers: 88200,
    viewers: 39100,
    viewerPeak: 1780,
    averageOnlineUsers: 760,
    transactionUsers: 1610,
  },
  {
    id: "demo-complete-3",
    profileUid: "comp-complete",
    profileName: "美妆直播间 A",
    profileAvatar: "",
    profileUrl: "https://example.com/beauty-a",
    sourceKeyword: "beauty_live_a",
    liveStartedAt: "2026-07-20T12:00:00.000+08:00",
    durationSeconds: 3600,
    exposedViewers: 72000,
    viewers: 31000,
    viewerPeak: 1550,
    averageOnlineUsers: 640,
    transactionUsers: 700,
  },
  {
    id: "demo-complete-4",
    profileUid: "comp-complete",
    profileName: "美妆直播间 A",
    profileAvatar: "",
    profileUrl: "https://example.com/beauty-a",
    sourceKeyword: "beauty_live_a",
    liveStartedAt: "2026-07-19T12:00:00.000+08:00",
    durationSeconds: 3600,
    exposedViewers: 62000,
    viewers: 26000,
    viewerPeak: 1400,
    averageOnlineUsers: 580,
    transactionUsers: 500,
  },
  {
    id: "demo-missing-fields-1",
    profileUid: "comp-missing-fields",
    profileName: "达人名称",
    profileAvatar: "",
    profileUrl: "https://example.com/beauty-b",
    sourceKeyword: "beauty_live_b",
    liveStartedAt: "2026-07-22T10:00:00.000+08:00",
    durationSeconds: 5400,
    exposedViewers: null,
    viewers: 22700,
    viewerPeak: 940,
    averageOnlineUsers: 420,
    transactionUsers: 690,
  },
  {
    id: "demo-complete-secondary-1",
    profileUid: "comp-complete-secondary",
    profileName: "母婴直播间 D",
    profileAvatar: "",
    profileUrl: "https://example.com/mother-baby-d",
    sourceKeyword: "mother_baby_live_d",
    liveStartedAt: "2026-07-20T12:00:00.000+08:00",
    durationSeconds: 4800,
    exposedViewers: 35600,
    viewers: 14800,
    viewerPeak: 660,
    averageOnlineUsers: 280,
    transactionUsers: 460,
  },
];

export const COMPETITOR_EMPTY_FILTER_TAG = "家清";

export function buildCompetitorProfiles() {
  return COMPETITOR_PROFILES.map((profile) => ({ ...profile }));
}

export function buildCompetitorSessions() {
  return COMPETITOR_SESSIONS.map((session) => ({ ...session }));
}

let profiles = [];
let sessions = [];

export function getCompetitorProfiles() {
  if (!profiles.length) profiles = buildCompetitorProfiles();
  return profiles;
}

export function getCompetitorSessions() {
  if (!sessions.length) sessions = buildCompetitorSessions();
  return sessions;
}

export function updateCompetitorProfileNote(uid, note) {
  const index = profiles.findIndex((profile) => profile.uid === uid);
  if (index < 0) return null;
  profiles[index] = { ...profiles[index], note: String(note || "") };
  return { ...profiles[index] };
}

export function removeCompetitorProfile(uid) {
  profiles = profiles.filter((profile) => profile.uid !== uid);
  sessions = sessions.filter((session) => session.profileUid !== uid);
}

export function clearCompetitors() {
  profiles = [];
  sessions = [];
}
