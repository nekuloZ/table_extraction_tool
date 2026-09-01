const {
  candidatesForCapture,
  normalizeCapturedAt,
  targetDecision,
  targetError,
} = require("../domain/plugin-account-target");
const {
  issuePluginAccountTargetToken,
  verifyPluginAccountTargetToken,
} = require("./plugin-account-target-token");
const crypto = require("node:crypto");
const { toShanghaiDate } = require("../db/time");

function createPluginAccountTargetService({
  liveDataSheetRepository,
  browserSessionContainerService,
  inputVersioningService,
  tokenSecret,
  now = () => new Date(),
}) {
  if (!liveDataSheetRepository) throw new Error("plugin account target requires live data sheet repository");
  if (!browserSessionContainerService) throw new Error("plugin account target requires browser session service");
  if (!inputVersioningService) throw new Error("plugin account target requires input version service");

  async function resolveContext(input = {}) {
    if (typeof browserSessionContainerService.getAccountTargetContext !== "function") {
      throw targetError("PLUGIN_CLIENT_OUTDATED", "服务端尚未启用插件账号目标上下文");
    }
    return browserSessionContainerService.getAccountTargetContext(input.captureContext || input);
  }

  async function queryCandidates(accountId, capturedAt) {
    if (typeof liveDataSheetRepository.listPluginTargetCandidates !== "function") {
      throw targetError("PLUGIN_TARGET_UNAVAILABLE", "服务端尚未启用插件账号目标查询");
    }
    const rows = await liveDataSheetRepository.listPluginTargetCandidates({
      accountId,
      businessDate: toShanghaiDate(capturedAt),
    });
    return candidatesForCapture({ accountId, capturedAt, sheets: rows });
  }

  function withTokens(decision, connectionId) {
    return {
      ...decision,
      candidates: decision.candidates.map((candidate) => ({
        ...candidate,
        selectionToken: issuePluginAccountTargetToken(
          {
            accountId: decision.accountId,
            connectionId,
            capturedAt: decision.capturedAt,
            sheetId: candidate.sheetId,
            revision: candidate.revision,
            matchBasis: candidate.matchBasis,
          },
          { secret: tokenSecret, now: () => now().getTime() }
        ),
      })),
    };
  }

  async function issueOperation(candidate) {
    const submissionKey = `plugin:live:account-target:${candidate.sheetId}:${crypto.randomUUID()}`;
    const token = await inputVersioningService.issuePluginToken({
      sheetType: "live",
      sheetId: candidate.sheetId,
      revision: candidate.revision,
      submissionKey,
      inputSchemaVersion: "live-v1",
    });
    return { ...candidate, operationToken: token, submissionKey, inputSchemaVersion: "live-v1" };
  }

  return {
    async resolve(input = {}) {
      const capturedAt = normalizeCapturedAt(input.capturedAt);
      const rollout = await browserSessionContainerService.getAccountTargetRollout();
      if (!rollout?.enabled) {
        return {
          status: "legacy_fallback",
          capturedAt: capturedAt.toISOString(),
          candidates: [],
          rollout,
        };
      }
      const context = await resolveContext(input);
      const candidates = await queryCandidates(context.connection.accountId, capturedAt);
      const decision = targetDecision({
        accountId: context.connection.accountId,
        capturedAt,
        sheets: candidates.map((candidate) => ({
          id: candidate.sheetId,
          revision: candidate.revision,
          room_id: candidate.roomId,
          room_name: candidate.roomName,
          account_id: candidate.accountId,
          account_name: candidate.accountName,
          business_date: candidate.businessDate,
          start_minute: candidate.startMinute,
          end_minute: candidate.endMinute,
          segment_no: candidate.segmentNo,
          actual_interval_confirmed_at: candidate.actualIntervalConfirmedAt,
        })),
      });
      const tokenized = withTokens(decision, context.connection.connectionId);
      const candidatesWithOperations = await Promise.all(tokenized.candidates.map(issueOperation));
      const resolved = {
        ...tokenized,
        candidates: candidatesWithOperations,
        connectionId: context.connection.connectionId,
        rollout,
      };
      if (resolved.target) {
        resolved.target = candidatesWithOperations.find((candidate) => candidate.sheetId === resolved.target.sheetId) || null;
      }
      return resolved;
    },

    async validateSubmission({ captureContext, sheet, selectionToken, capturedAt }) {
      const context = await resolveContext({ captureContext });
      if (!context.rollout?.enabled) {
        throw targetError("PLUGIN_CLIENT_OUTDATED", "插件账号目标尚未完成两台电脑升级验收");
      }
      const payload = verifyPluginAccountTargetToken(selectionToken, {
        secret: tokenSecret,
        now: () => now().getTime(),
      });
      const normalizedCapturedAt = normalizeCapturedAt(capturedAt || payload.capturedAt);
      const sheetId = Number(sheet?.id);
      const revision = Number(sheet?.revision);
      if (
        payload.accountId !== context.connection.accountId ||
        payload.connectionId !== context.connection.connectionId ||
        payload.sheetId !== sheetId ||
        payload.revision !== revision ||
        payload.capturedAt !== normalizedCapturedAt.toISOString()
      ) {
        throw targetError("PLUGIN_TARGET_STALE", "插件目标已变化，请重新匹配");
      }
      const candidates = await queryCandidates(payload.accountId, normalizedCapturedAt);
      const candidate = candidates.find((item) =>
        item.sheetId === payload.sheetId &&
        item.revision === payload.revision &&
        item.matchBasis === payload.matchBasis
      );
      if (!candidate) {
        throw targetError("PLUGIN_TARGET_STALE", "插件目标已变化，请重新匹配");
      }
      return { candidate, context, selectionMode: "account_target_v1" };
    },

    async markSmoke({ captureContext, selectionToken }) {
      const context = await resolveContext({ captureContext });
      const payload = verifyPluginAccountTargetToken(selectionToken, {
        secret: tokenSecret,
        now: () => now().getTime(),
      });
      if (
        payload.accountId !== context.connection.accountId ||
        payload.connectionId !== context.connection.connectionId
      ) {
        throw targetError("PLUGIN_TARGET_STALE", "插件目标已变化，请重新匹配");
      }
      const saved = await browserSessionContainerService.markAccountTargetSmoke({
        connectionId: context.connection.connectionId,
        deviceId: context.device.id,
      });
      return {
        connection: saved,
        recordedAt: now().toISOString(),
      };
    },
  };
}

module.exports = {
  createPluginAccountTargetService,
};
