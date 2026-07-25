const crypto = require("node:crypto");

function normalizeText(value) {
  return String(value ?? "").trim();
}

const INVALID_PROFILE_NAMES = new Set([
  "达人主页",
  "达人昵称",
  "达人名称",
  "达人名",
  "详情",
  "添加达人库",
  "在线沟通",
]);

function isInvalidProfileName(value) {
  const text = normalizeText(value);
  return (
    !text ||
    INVALID_PROFILE_NAMES.has(text) ||
    /^(首页|推商品|找达人|管合作|看数据)$/.test(text)
  );
}

function normalizeProfileName(value) {
  const text = normalizeText(value);
  return isInvalidProfileName(text) ? "" : text;
}

function normalizeAvatar(value) {
  const text = normalizeText(value);
  if (!text) return "";
  if (/^data:image\/(gif|svg\+xml)/i.test(text)) return "";
  if (/auxo_empty_no_content|placeholder/i.test(text)) return "";
  return text;
}

function sha1Short(value, length = 20) {
  return crypto.createHash("sha1").update(value).digest("hex").slice(0, length);
}

function canonicalProfileUrl(value) {
  const text = normalizeText(value);
  if (!text) return "";
  try {
    const url = new URL(text);
    const uid = normalizeText(url.searchParams.get("uid"));
    if (
      uid &&
      /(^|\.)jinritemai\.com$/i.test(url.hostname) &&
      url.pathname.startsWith("/dashboard/servicehall/daren-profile")
    ) {
      return `https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=${encodeURIComponent(
        uid
      )}`;
    }
    url.hash = "";
    return url.toString();
  } catch {
    return text;
  }
}

function profileUidFromUrl(value) {
  const text = normalizeText(value);
  if (!text) return "";
  try {
    return normalizeText(new URL(text).searchParams.get("uid"));
  } catch {
    return "";
  }
}

function stableProfileUid({ uid, profileUrl, name, keyword }) {
  const urlUid = profileUidFromUrl(profileUrl);
  const directUid = normalizeText(urlUid || uid);
  if (directUid) return directUid;
  const canonicalUrl = canonicalProfileUrl(profileUrl);
  if (canonicalUrl) return `url_${sha1Short(canonicalUrl)}`;
  const fallbackName = normalizeText(name);
  const fallbackKeyword = normalizeText(keyword);
  if (fallbackName) return `name_${sha1Short(`${fallbackKeyword}|${fallbackName}`)}`;
  return "";
}

function profileDedupKeys(profile = {}) {
  const keys = [];
  const uid = normalizeText(profile.uid);
  const profileUrl = canonicalProfileUrl(profile.profileUrl || profile.profile_url);
  const name = normalizeProfileName(profile.name).toLowerCase();
  const summary = normalizeText(profile.summary).toLowerCase();

  if (uid) keys.push(`uid:${uid}`);
  if (profileUrl) keys.push(`url:${profileUrl}`);
  if (name && summary) {
    keys.push(`name-summary:${name}|${summary}`);
  }
  return keys;
}

function mergeCompetitorProfile(base, incoming) {
  const baseAvatar = normalizeAvatar(base.avatar);
  const incomingAvatar = normalizeAvatar(incoming.avatar);
  return {
    ...base,
    uid: base.uid || incoming.uid,
    name: base.name || incoming.name,
    avatar: baseAvatar || incomingAvatar,
    summary: base.summary || incoming.summary,
    profileUrl: base.profileUrl || incoming.profileUrl,
    sourceKeyword: base.sourceKeyword || incoming.sourceKeyword,
    overview:
      Object.keys(base.overview || {}).length > 0 ? base.overview : incoming.overview,
    rawPayload: base.rawPayload || incoming.rawPayload,
  };
}

function dedupeCompetitorProfiles(profiles = []) {
  const entriesByKey = new Map();
  const result = [];
  for (const profile of profiles) {
    const keys = profileDedupKeys(profile);
    if (!keys.length) continue;
    const existingEntry = keys.map((key) => entriesByKey.get(key)).find(Boolean);
    if (existingEntry) {
      Object.assign(
        existingEntry.profile,
        mergeCompetitorProfile(existingEntry.profile, profile)
      );
      profileDedupKeys(existingEntry.profile).forEach((key) => {
        entriesByKey.set(key, existingEntry);
      });
      continue;
    }
    const entry = { profile: { ...profile } };
    result.push(entry.profile);
    keys.forEach((key) => entriesByKey.set(key, entry));
  }
  return result;
}

function parseNumber(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const text = normalizeText(value)
    .replace(/,/g, "")
    .replace(/￥/g, "")
    .replace(/¥/g, "")
    .replace(/暂无[^0-9.-]*/g, "");
  if (!text || text === "-" || text === "--") return null;
  const match = text.match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const number = Number(match[0]);
  if (!Number.isFinite(number)) return null;
  if (text.includes("万")) return Math.round(number * 10000);
  return number;
}

function parseInteger(value) {
  const number = parseNumber(value);
  return number === null ? null : Math.round(number);
}

function parseDurationSeconds(value) {
  const text = normalizeText(value);
  if (!text) return null;
  const hour = Number(
    text.match(/(\d+(?:\.\d+)?)\s*小时/)?.[1] ||
      text.match(/(\d+(?:\.\d+)?)\s*h(?![a-z])/i)?.[1] ||
      0
  );
  const minute = Number(
    text.match(/(\d+(?:\.\d+)?)\s*分钟/)?.[1] ||
      text.match(/(\d+(?:\.\d+)?)\s*m(?![a-z])/i)?.[1] ||
      0
  );
  const second = Number(
    text.match(/(\d+(?:\.\d+)?)\s*秒/)?.[1] ||
      text.match(/(\d+(?:\.\d+)?)\s*s(?![a-z])/i)?.[1] ||
      0
  );
  const total = hour * 3600 + minute * 60 + second;
  return total > 0 ? Math.round(total) : null;
}

function parseLiveInfo(value) {
  const text = normalizeText(value);
  let dateMatch = text.match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!dateMatch) {
    const shortDateMatch = text.match(/(\d{1,2})[/-](\d{1,2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (shortDateMatch) {
      dateMatch = [
        shortDateMatch[0],
        String(new Date().getFullYear()),
        shortDateMatch[1],
        shortDateMatch[2],
        shortDateMatch[3],
        shortDateMatch[4],
        shortDateMatch[5] || "00",
      ];
    }
  }
  const liveStartedAt = dateMatch
    ? `${dateMatch[1]}-${dateMatch[2].padStart(2, "0")}-${dateMatch[3].padStart(
        2,
        "0"
      )}T${dateMatch[4].padStart(2, "0")}:${dateMatch[5]}:${
        dateMatch[6] || "00"
      }+08:00`
    : null;
  return {
    liveStartedAt,
    durationSeconds: parseDurationSeconds(text),
    text,
  };
}

function metricValue(rowByHeader, aliases) {
  for (const alias of aliases) {
    const exact = rowByHeader[alias];
    if (exact !== undefined) return exact;
    const fuzzyKey = Object.keys(rowByHeader).find((key) => key.includes(alias));
    if (fuzzyKey) return rowByHeader[fuzzyKey];
  }
  return "";
}

function rowObjectFromTable(headers = [], row = []) {
  const result = {};
  headers.forEach((header, index) => {
    result[normalizeText(header)] = row[index] ?? "";
  });
  return result;
}

function stableLiveKey({ profileUid, liveInfo, row, index }) {
  if (profileUid && liveInfo.liveStartedAt) {
    const stableBase = [
      profileUid,
      liveInfo.liveStartedAt,
      liveInfo.durationSeconds || "",
    ].join("|");
    return crypto.createHash("sha1").update(stableBase).digest("hex").slice(0, 20);
  }
  const base = [
    liveInfo.liveStartedAt || "",
    liveInfo.text || "",
    index,
    JSON.stringify(row),
  ].join("|");
  return crypto.createHash("sha1").update(base).digest("hex").slice(0, 20);
}

function normalizeCompetitorPayload(payload = {}) {
  const keyword = normalizeText(payload.keyword);
  const opened = payload.opened || payload.profile || {};
  const openedAuthorBase = opened.author_base || {};
  const name = normalizeProfileName(
    opened.name || openedAuthorBase.nickname || payload.name
  );
  const profileUrl = canonicalProfileUrl(opened.profileUrl || opened.profile_url);
  const uid = stableProfileUid({
    uid: openedAuthorBase.uid || opened.uid || payload.uid,
    profileUrl,
    name,
    keyword,
  });
  if (!uid) {
    const error = new Error("同行达人身份缺失");
    error.status = 400;
    error.expose = true;
    throw error;
  }
  const sceneTable = payload.sceneTable || {};
  const headers = Array.isArray(sceneTable.headers) ? sceneTable.headers : [];
  const rows = Array.isArray(sceneTable.rows) ? sceneTable.rows : [];
  const profile = {
    uid,
    name,
    avatar:
      normalizeAvatar(opened.avatar) ||
      normalizeAvatar(openedAuthorBase.avatar) ||
      normalizeAvatar(openedAuthorBase.avatar_big) ||
      normalizeAvatar(payload.avatar),
    summary: normalizeText(
      opened.followerCount ||
        opened.fansCount ||
        opened.summary ||
        payload.followerCount ||
        payload.fansCount ||
        payload.summary
    ),
    profileUrl,
    // 抖音号：跨采集稳定的达人身份。buyin uid 每次会话轮换，档案合并以 douyinAccountId 为准。
    // 回退链不含 aweme_id：抖音语义里它是作品 ID，不能当达人身份键（eng-review M3）
    douyinAccountId: normalizeText(
      opened.douyinAccountId ||
        opened.douyin_account_id ||
        openedAuthorBase.douyinAccountId ||
        openedAuthorBase.unique_id ||
        payload.douyinAccountId ||
        payload.douyin_account_id
    ),
    sourceKeyword: keyword,
    overview: payload.overview || {},
    rawPayload: payload,
  };
  const sessions = rows.map((row, index) => {
    const rowByHeader = rowObjectFromTable(headers, row);
    const liveSource = metricValue(rowByHeader, [
      "直播信息",
      "开播时间",
      "日期/场次",
      "日期",
      "开播",
    ]);
    const durationSource = metricValue(rowByHeader, ["直播时长", "时长", "直播信息"]);
    const liveInfo = parseLiveInfo(
      [liveSource, durationSource].filter(Boolean).join(" ")
    );
    return {
      profileUid: uid,
      liveKey: stableLiveKey({ profileUid: uid, liveInfo, row, index }),
      liveStartedAt: liveInfo.liveStartedAt,
      durationSeconds: liveInfo.durationSeconds,
      exposedViewers: parseInteger(
        metricValue(rowByHeader, ["直播间曝光人数", "曝光人数", "曝光"])
      ),
      viewers: parseInteger(metricValue(rowByHeader, ["观看人数", "观看"])),
      transactionUsers: parseInteger(metricValue(rowByHeader, ["成交人数", "成交"])),
      viewerPeak: parseInteger(
        metricValue(rowByHeader, [
          "峰值在线人数",
          "峰值在线",
          "人数峰值",
          "峰值人数",
        ])
      ),
      averageOnlineUsers: parseInteger(
        metricValue(rowByHeader, ["平均在线人数", "平均在线"])
      ),
      productsText: normalizeText(
        metricValue(rowByHeader, ["带货商品", "商品/备注", "商品"])
      ),
      rawRow: { headers, row, rowByHeader },
    };
  });
  return {
    keyword,
    profile,
    sessions,
    summary: {
      profileCount: 1,
      sessionCount: sessions.length,
    },
  };
}

function normalizeCompetitorSearchList(payload = {}) {
  const keyword = normalizeText(payload.keyword);
  const items = Array.isArray(payload.items) ? payload.items : [];
  const profiles = items
    .map((item) => {
      const authorBase = item.author_base || item.authorBase || {};
      const name = normalizeProfileName(item.name || authorBase.nickname);
      const profileUrl = canonicalProfileUrl(item.profileUrl || item.profile_url);
      const uid = stableProfileUid({
        uid: authorBase.uid || item.uid,
        profileUrl,
        name,
        keyword,
      });
      return {
        uid,
        name,
        avatar:
          normalizeAvatar(item.avatar) ||
          normalizeAvatar(authorBase.avatar) ||
          normalizeAvatar(authorBase.avatar_big),
        summary: normalizeText(
          item.followerCount ||
            item.fansCount ||
            item.summary ||
            authorBase.follower_count ||
            authorBase.fans_count ||
            authorBase.fans_num
        ),
        profileUrl,
        // 回退链不含 aweme_id（作品 ID，非达人身份）
        douyinAccountId: normalizeText(
          item.douyinAccountId ||
            item.douyin_account_id ||
            authorBase.douyinAccountId ||
            authorBase.unique_id
        ),
        sourceKeyword: keyword,
        overview: {},
        rawPayload: item,
      };
    })
    .filter((profile) => profile.uid);
  const dedupedProfiles = dedupeCompetitorProfiles(profiles);
  return {
    keyword,
    profiles: dedupedProfiles,
    summary: {
      profileCount: dedupedProfiles.length,
      sessionCount: 0,
    },
  };
}

module.exports = {
  canonicalProfileUrl,
  dedupeCompetitorProfiles,
  normalizeCompetitorSearchList,
  normalizeCompetitorPayload,
  normalizeAvatar,
  normalizeProfileName,
  parseDurationSeconds,
  parseInteger,
  parseLiveInfo,
  parseNumber,
  stableProfileUid,
};
