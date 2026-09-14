const {
  normalizeCompetitorPayload,
  normalizeCompetitorSearchList,
} = require("../domain/competitor-metrics");
const {
  serializeProfile,
  serializeSession,
} = require("../db/repositories/competitor-repository");

function competitorError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function normalizeText(value) {
  return String(value || "").trim();
}

function normalizeProfileNote(value) {
  if (value === null || value === undefined) return "";
  if (typeof value !== "string") {
    throw competitorError("同行账号备注必须是文本");
  }
  const note = value.replace(/\r\n?/g, "\n").trim();
  if (note.length > 500) {
    throw competitorError("同行账号备注不能超过 500 个字符");
  }
  return note;
}

function uniqueProfilesByUid(profiles = []) {
  const seen = new Set();
  const result = [];
  for (const profile of profiles) {
    const uid = normalizeText(profile.uid);
    if (!uid || seen.has(uid)) continue;
    seen.add(uid);
    result.push(profile);
  }
  return result;
}

function manualTagText(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  return (
    value.tag ||
    value.label ||
    value.name ||
    value.title ||
    value.value ||
    value.text ||
    value.productName ||
    value.productTitle ||
    ""
  );
}

function normalizeManualTags(value) {
  const source = Array.isArray(value)
    ? value.flatMap((item) => String(manualTagText(item) || "").split(/[、,，/|]/))
    : String(manualTagText(value) || "").split(/[、,，/|]/);
  const seen = new Set();
  const tags = [];
  source
    .map((item) => normalizeText(item).replace(/\s+/g, " "))
    .filter((item) => item && item !== "[object Object]")
    .forEach((item) => {
      const key = item.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      tags.push(item.slice(0, 40));
    });
  return tags.slice(0, 8);
}

function createCompetitorService({ repository }) {
  return {
    async listProfiles(query = {}) {
      const rows = await repository.listProfiles({
        keyword: normalizeText(query.keyword),
        limit: query.limit,
      });
      return rows.map(serializeProfile);
    },

    async listSessions(query = {}) {
      const rows = await repository.listSessions({
        profileUid: normalizeText(query.profileUid),
        keyword: normalizeText(query.keyword),
        limit: query.limit,
      });
      return rows.map(serializeSession);
    },

    // The second argument is server-owned claim context, never read from payload.
    async importPayload(payload = {}, confirmedProfile = null) {
      if (confirmedProfile && (!normalizeText(confirmedProfile.profileUid) || Array.isArray(payload.items))) {
        throw competitorError("Invalid confirmed profile projection", 409);
      }
      if (Array.isArray(payload.items)) {
        const normalized = normalizeCompetitorSearchList(payload);
        const profiles = [];
        for (const profile of uniqueProfilesByUid(normalized.profiles)) {
          profiles.push(serializeProfile(await repository.upsertProfile(profile)));
        }
        return {
          keyword: normalized.keyword,
          profiles,
          sessions: [],
          summary: {
            profileCount: profiles.length,
            sessionCount: 0,
          },
        };
      }
      const normalized = normalizeCompetitorPayload(payload);
      const profile = confirmedProfile
        ? await repository.updateCollectedProfile(confirmedProfile.profileUid, normalized.profile)
        : await repository.upsertProfile(normalized.profile);
      if (confirmedProfile && !profile) {
        const error = competitorError("Confirmed profile no longer exists", 409);
        error.code = "CONFIRMED_PROFILE_MISSING";
        throw error;
      }
      const profileUid = profile?.uid || normalized.profile.uid;
      const sessions = await repository.upsertSessions(
        normalized.sessions.map((session) => ({
          ...session,
          profileUid,
        }))
      );
      return {
        keyword: normalized.keyword,
        profile: serializeProfile(profile),
        sessions: sessions.map(serializeSession),
        summary: {
          profileCount: profile ? 1 : 0,
          sessionCount: sessions.length,
        },
      };
    },

    async deleteProfile(uid) {
      const normalizedUid = normalizeText(uid);
      if (!normalizedUid) throw competitorError("达人 uid 缺失");
      const deleted = await repository.deleteProfile(normalizedUid);
      if (!deleted) throw competitorError("没有找到这个同行达人", 404);
      return {
        uid: normalizedUid,
        deleted: true,
      };
    },

    async updateProfileTags(uid, body = {}) {
      const normalizedUid = normalizeText(uid);
      if (!normalizedUid) throw competitorError("达人 uid 缺失");
      const tags = normalizeManualTags(body.tags);
      const profile = await repository.updateProfileTags(normalizedUid, tags);
      if (!profile) throw competitorError("没有找到这个同行达人", 404);
      return {
        uid: normalizedUid,
        manualTags: serializeProfile(profile).manualTags,
      };
    },

    async updateProfileNote(uid, body = {}) {
      const normalizedUid = normalizeText(uid);
      if (!normalizedUid) throw competitorError("达人 uid 缺失");
      const note = normalizeProfileNote(body.note);
      const profile = await repository.updateProfileNote(normalizedUid, note);
      if (!profile) throw competitorError("没有找到这个同行达人", 404);
      return serializeProfile(profile);
    },

    async clearAllData() {
      const summary = await repository.clearAllData();
      return {
        cleared: true,
        summary,
      };
    },
  };
}

module.exports = {
  createCompetitorService,
};
