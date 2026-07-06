const {
  normalizeCompetitorPayload,
  normalizeCompetitorSearchList,
} = require("../domain/competitor-metrics");
const {
  serializeProfile,
  serializeRun,
  serializeSession,
} = require("../db/repositories/competitor-repository");

const MODES = new Set(["search_only", "search_and_detail"]);
const RUN_STATUSES = new Set([
  "pending",
  "running",
  "login_required",
  "completed",
  "failed",
  "cancelled",
]);

function competitorError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function normalizeText(value) {
  return String(value || "").trim();
}

function normalizeMode(value) {
  const mode = normalizeText(value || "search_and_detail");
  if (!MODES.has(mode)) throw competitorError("采集模式不正确");
  return mode;
}

function normalizeLimit(value) {
  const limit = Number(value || 1);
  if (!Number.isInteger(limit) || limit <= 0) {
    throw competitorError("抓取数量必须是正整数");
  }
  return Math.min(limit, 50);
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

    async listRuns(query = {}) {
      return (await repository.listRuns({ limit: query.limit })).map(serializeRun);
    },

    async createRun(input = {}) {
      const keyword = normalizeText(input.keyword);
      if (!keyword) throw competitorError("请输入同行搜索关键词");
      const mode = normalizeMode(input.mode);
      const limit = normalizeLimit(input.limit);
      const row = await repository.createRun({
        keyword,
        mode,
        limitCount: limit,
        payload: {
          createdBy: "dashboard",
          requestedAt: new Date().toISOString(),
        },
      });
      return serializeRun(row);
    },

    async claimNextRun(input = {}) {
      return serializeRun(
        await repository.claimNextRun({
          executorId: normalizeText(input.executorId || "local-playwright"),
        })
      );
    },

    async updateRunProgress(id, input = {}) {
      const status = input.status ? normalizeText(input.status) : "";
      if (status && !RUN_STATUSES.has(status)) {
        throw competitorError("任务状态不正确");
      }
      return serializeRun(
        await repository.updateRunProgress(id, {
          status: status || null,
          current: input.current,
          total: input.total,
          message: normalizeText(input.message),
        })
      );
    },

    async markRunFailed(id, input = {}) {
      const status =
        normalizeText(input.status) === "login_required"
          ? "login_required"
          : "failed";
      return serializeRun(
        await repository.failRun(id, {
          status,
          message: normalizeText(input.message || input.errorMessage),
        })
      );
    },

    async importPayload(payload = {}) {
      if (Array.isArray(payload.items)) {
        const normalized = normalizeCompetitorSearchList(payload);
        const profiles = [];
        for (const profile of normalized.profiles) {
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
      const profile = await repository.upsertProfile(normalized.profile);
      const sessions = await repository.upsertSessions(normalized.sessions);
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

    async completeRun(id, input = {}) {
      let importResult = null;
      if (input.result) {
        importResult = await this.importPayload(input.result);
      }
      const summary = input.summary || importResult?.summary || {};
      return serializeRun(
        await repository.completeRun(id, {
          summary,
          payload: {
            completedBy: normalizeText(input.executorId || "local-playwright"),
            completedAt: new Date().toISOString(),
          },
        })
      );
    },
  };
}

module.exports = {
  createCompetitorService,
};
