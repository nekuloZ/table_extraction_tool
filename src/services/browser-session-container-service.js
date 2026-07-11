const {
  connectionScopeMatchesSheet,
  normalizeConnection,
  normalizeContainer,
  normalizeInstallation,
} = require("../domain/browser-session-container");

function browserSessionError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function normalizeInstallationId(value) {
  const id = String(value || "").trim();
  if (!id) throw browserSessionError("缺少插件安装实例 ID");
  return id;
}

function serializeContainer(row) {
  if (!row) return null;
  return {
    id: String(row.id || ""),
    label: String(row.label || ""),
    mode: String(row.mode || ""),
  };
}

function serializeInstallation(row) {
  if (!row) return null;
  return {
    id: String(row.id || ""),
    containerId: String(row.container_id || row.containerId || ""),
    extensionVersion: String(
      row.extension_version || row.extensionVersion || ""
    ),
  };
}

function serializeConnection(row) {
  if (!row) return null;
  return {
    sourceType: String(row.source_type || row.sourceType || ""),
    roomName: String(row.room_name || row.roomName || ""),
    accountName: String(row.account_name || row.accountName || ""),
    containerId: String(row.container_id || row.containerId || ""),
  };
}

function createBrowserSessionContainerService({ repository }) {
  if (!repository) throw new Error("browser session repository is required");

  async function requireInstallationForContainer(installationId, containerId) {
    const installation = await repository.getInstallation(installationId);
    if (!installation) {
      throw browserSessionError("当前浏览器插件尚未登记会话容器", 409);
    }
    if (String(installation.container_id || "") !== containerId) {
      throw browserSessionError("当前插件安装实例不属于此浏览器容器", 409);
    }
    return installation;
  }

  return {
    async registerInstallation(input = {}) {
      const container = normalizeContainer(input.container);
      const installation = normalizeInstallation(input.installation);
      if (installation.containerId !== container.id) {
        throw browserSessionError("插件安装实例与浏览器容器不匹配");
      }
      const saved = await repository.registerInstallation({
        container,
        installation,
      });
      return {
        container: serializeContainer(saved.container),
        installation: serializeInstallation(saved.installation),
      };
    },

    async claimConnection(input = {}) {
      const installationId = normalizeInstallationId(input.installationId);
      const connection = normalizeConnection(input);
      await requireInstallationForContainer(installationId, connection.containerId);
      const result = await repository.claimConnection(connection);
      if (result.status === "conflict") {
        throw browserSessionError("该数据连接已归属另一个浏览器容器", 409);
      }
      return {
        ...serializeConnection(result.connection),
        status: "claimed",
      };
    },

    async assertCompassSubmission({ captureContext, sheet } = {}) {
      if (!captureContext) return null;
      const installationId = normalizeInstallationId(captureContext.installationId);
      const connection = normalizeConnection(captureContext);
      if (connection.sourceType !== "compass") {
        throw browserSessionError("直播数据单只接受罗盘浏览器容器上下文", 409);
      }
      await requireInstallationForContainer(installationId, connection.containerId);
      if (!connectionScopeMatchesSheet(connection, sheet)) {
        throw browserSessionError("浏览器连接与目标直播数据单范围不一致", 409);
      }
      const saved = await repository.getConnection(connection);
      if (!saved) {
        throw browserSessionError("当前数据连接尚未归属浏览器容器", 409);
      }
      if (String(saved.container_id || "") !== connection.containerId) {
        throw browserSessionError("当前浏览器容器不属于此数据连接", 409);
      }
      return {
        installation: serializeInstallation(
          await repository.getInstallation(installationId)
        ),
        connection: serializeConnection(saved),
      };
    },
  };
}

module.exports = {
  browserSessionError,
  createBrowserSessionContainerService,
  serializeConnection,
  serializeContainer,
  serializeInstallation,
};
