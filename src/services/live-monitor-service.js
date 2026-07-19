const { buildLiveMonitorStatus } = require("../domain/live-monitoring");

function validationError(message) {
  const error = new Error(message);
  error.status = 400;
  error.expose = true;
  return error;
}

function requiredText(value, label) {
  const normalized = String(value || "").trim();
  if (!normalized) throw validationError(`${label}不能为空`);
  return normalized;
}

function createLiveMonitorService({ captureLabRepository, now = () => new Date() }) {
  if (!captureLabRepository?.listMonitorRuns) {
    throw new Error("live monitor requires capture lab repository");
  }
  return {
    async getStatus({ roomName, accountName } = {}) {
      const scope = {
        roomName: requiredText(roomName, "直播间"),
        accountName: requiredText(accountName, "账号"),
      };
      const runs = await captureLabRepository.listMonitorRuns({
        ...scope,
        maxSessions: 13,
      });
      return {
        ...buildLiveMonitorStatus(runs, { now: now() }),
        scope,
      };
    },
  };
}

module.exports = { createLiveMonitorService, validationError };
