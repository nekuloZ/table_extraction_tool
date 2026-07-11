function rand(max) {
  return Math.round(Math.random() * max);
}

const COMPETITOR_PROFILES = [
  { uid: "comp-1", name: "竞品达人 A", sourceKeyword: "pingpinA", profileUrl: "https://example.com/a" },
  { uid: "comp-2", name: "竞品达人 B", sourceKeyword: "pingpinB", profileUrl: "https://example.com/b" },
  { uid: "comp-3", name: "竞品达人 C", sourceKeyword: "pingpinC", profileUrl: "" },
  { uid: "comp-4", name: "竞品达人 D", sourceKeyword: "pingpinD", profileUrl: "https://example.com/d" },
];

export function buildCompetitorProfiles() {
  return COMPETITOR_PROFILES.map((p) => ({
    ...p,
    avatar: "",
    sessionCount: rand(5) + 1,
    followerCount: rand(500000) + 10000,
  }));
}

export function buildCompetitorSessions() {
  const sessions = [];
  let id = 1;
  COMPETITOR_PROFILES.forEach((profile) => {
    const count = rand(3) + 1;
    for (let i = 0; i < count; i++) {
      const date = new Date(Date.now() - i * 86400000);
      sessions.push({
        id: id++,
        profileUid: profile.uid,
        profileName: profile.name,
        profileAvatar: "",
        profileUrl: profile.profileUrl,
        sourceKeyword: profile.sourceKeyword,
        liveStartedAt: date.toISOString(),
        durationSeconds: rand(7200) + 1800,
        exposedViewers: rand(100000) + 5000,
        viewers: rand(50000) + 3000,
        viewerPeak: rand(2000) + 100,
        averageOnlineUsers: rand(800) + 50,
        transactionUsers: rand(1000) + 50,
      });
    }
  });
  return sessions;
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

export function removeCompetitorProfile(uid) {
  profiles = profiles.filter((p) => p.uid !== uid);
  sessions = sessions.filter((s) => s.profileUid !== uid);
}

export function clearCompetitors() {
  profiles = [];
  sessions = [];
}
