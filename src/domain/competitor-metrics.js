const crypto = require("node:crypto");

function normalizeText(value) {
  return String(value ?? "").trim();
}

function isInvalidProfileName(value) {
  const text = normalizeText(value);
  return (
    !text ||
    text === "达人主页" ||
    text === "详情" ||
    text === "添加达人库" ||
    text === "在线沟通"
  );
}

function normalizeProfileName(value) {
  const text = normalizeText(value);
  return isInvalidProfileName(text) ? "" : text;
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
  const hour = Number(text.match(/(\d+(?:\.\d+)?)\s*小时/)?.[1] || 0);
  const minute = Number(text.match(/(\d+(?:\.\d+)?)\s*分钟/)?.[1] || 0);
  const second = Number(text.match(/(\d+(?:\.\d+)?)\s*秒/)?.[1] || 0);
  const total = hour * 3600 + minute * 60 + second;
  return total > 0 ? Math.round(total) : null;
}

function parseLiveInfo(value) {
  const text = normalizeText(value);
  const dateMatch = text.match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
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
  const name = normalizeProfileName(opened.name || payload.name);
  const profileUrl = canonicalProfileUrl(opened.profileUrl || opened.profile_url);
  const uid = stableProfileUid({
    uid: opened.uid || payload.uid,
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
    avatar: normalizeText(opened.avatar || payload.avatar),
    summary: normalizeText(opened.summary || payload.summary),
    profileUrl,
    sourceKeyword: keyword,
    overview: payload.overview || {},
    rawPayload: payload,
  };
  const sessions = rows.map((row, index) => {
    const rowByHeader = rowObjectFromTable(headers, row);
    const liveInfo = parseLiveInfo(metricValue(rowByHeader, ["直播信息"]));
    return {
      profileUid: uid,
      liveKey: stableLiveKey({ profileUid: uid, liveInfo, row, index }),
      liveStartedAt: liveInfo.liveStartedAt,
      durationSeconds: liveInfo.durationSeconds,
      exposedViewers: parseInteger(
        metricValue(rowByHeader, ["直播间曝光人数", "曝光人数"])
      ),
      viewers: parseInteger(metricValue(rowByHeader, ["观看人数"])),
      transactionUsers: parseInteger(metricValue(rowByHeader, ["成交人数"])),
      viewerPeak: parseInteger(metricValue(rowByHeader, ["人数峰值"])),
      averageOnlineUsers: parseInteger(
        metricValue(rowByHeader, ["平均在线人数"])
      ),
      productsText: normalizeText(metricValue(rowByHeader, ["带货商品"])),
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
      const name = normalizeProfileName(item.name);
      const profileUrl = canonicalProfileUrl(item.profileUrl || item.profile_url);
      const uid = stableProfileUid({
        uid: item.uid,
        profileUrl,
        name,
        keyword,
      });
      return {
        uid,
        name,
        avatar: normalizeText(item.avatar),
        summary: normalizeText(item.summary),
        profileUrl,
        sourceKeyword: keyword,
        overview: {},
        rawPayload: item,
      };
    })
    .filter((profile) => profile.uid);
  return {
    keyword,
    profiles,
    summary: {
      profileCount: profiles.length,
      sessionCount: 0,
    },
  };
}

module.exports = {
  canonicalProfileUrl,
  normalizeCompetitorSearchList,
  normalizeCompetitorPayload,
  normalizeProfileName,
  parseDurationSeconds,
  parseInteger,
  parseLiveInfo,
  parseNumber,
  stableProfileUid,
};
