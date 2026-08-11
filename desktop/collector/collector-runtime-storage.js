const fsPromises = require("node:fs/promises");
const path = require("node:path");

// 仅保存本机运行时文件。所有字段校验仍由 runtime 的领域规范化函数提供，
// 这样存储层不会复制协议规则，也不会绕过终端会话注册表。
function createCollectorRuntimeStorage({
  fileSystem = fsPromises,
  normalizeCollectorSource,
  normalizeCollectionSession,
  normalizePendingCollectionReport,
  normalizePendingIdentityLookupReport,
  sourceKey,
  pendingCollectionReportKey,
  pendingIdentityLookupReportKey,
  collectorRuntimeError,
  collectionSessionProtocolVersion,
} = {}) {
  const required = {
    normalizeCollectorSource,
    normalizeCollectionSession,
    normalizePendingCollectionReport,
    normalizePendingIdentityLookupReport,
    sourceKey,
    pendingCollectionReportKey,
    pendingIdentityLookupReportKey,
    collectorRuntimeError,
  };
  for (const [name, value] of Object.entries(required)) {
    if (typeof value !== "function") throw new Error(`collector runtime storage requires ${name}`);
  }
  if (!Number.isInteger(collectionSessionProtocolVersion) || collectionSessionProtocolVersion <= 0) {
    throw new Error("collector runtime storage requires collection session protocol version");
  }

  async function writeJsonAtomically(filePath, value) {
    await fileSystem.mkdir(path.dirname(filePath), { recursive: true });
    const temporaryPath = `${filePath}.tmp`;
    await fileSystem.writeFile(temporaryPath, JSON.stringify(value, null, 2) + "\n", "utf8");
    await fileSystem.rename(temporaryPath, filePath);
  }

  return {
    async readSources({ sourcePath } = {}) {
      try {
        const parsed = JSON.parse(await fileSystem.readFile(sourcePath, "utf8"));
        const entries = Array.isArray(parsed?.sources) ? parsed.sources : [];
        const sources = new Map();
        for (const item of entries) {
          const source = normalizeCollectorSource(item);
          sources.set(sourceKey(source), source);
        }
        return sources;
      } catch (error) {
        if (error?.code === "ENOENT") return new Map();
        if (error?.name === "SyntaxError" || error?.code === "collector_runtime_invalid_input") {
          throw collectorRuntimeError(
            "采集终端来源配置损坏，请重新在已登录会话中绑定",
            "collector_runtime_sources_invalid"
          );
        }
        throw error;
      }
    },

    async writeSources({ sourcePath, sources } = {}) {
      await writeJsonAtomically(sourcePath, {
        version: 1,
        sources: Array.from(sources.values()),
      });
    },

    async readCollectionSessions({ sessionPath } = {}) {
      try {
        const parsed = JSON.parse(await fileSystem.readFile(sessionPath, "utf8"));
        if (Number(parsed?.version) !== collectionSessionProtocolVersion) {
          throw collectorRuntimeError("同行采集会话配置版本不兼容，请重新绑定", "SESSION_PROTOCOL_MISMATCH", 409);
        }
        const entries = Array.isArray(parsed?.sessions) ? parsed.sessions : [];
        const sessions = new Map();
        for (const item of entries) {
          const session = normalizeCollectionSession(item);
          sessions.set(String(session.collectionSessionId), session);
        }
        return sessions;
      } catch (error) {
        if (error?.code === "ENOENT") return new Map();
        if (error?.name === "SyntaxError" || error?.code === "collector_runtime_invalid_session") {
          throw collectorRuntimeError("同行采集会话配置损坏，请重新在已登录会话中绑定", "collector_runtime_sessions_invalid");
        }
        throw error;
      }
    },

    async writeCollectionSessions({ sessionPath, sessions } = {}) {
      await writeJsonAtomically(sessionPath, {
        version: collectionSessionProtocolVersion,
        sessions: Array.from(sessions.values()),
      });
    },

    async readPendingCollectionReports({ pendingReportPath } = {}) {
      try {
        const parsed = JSON.parse(await fileSystem.readFile(pendingReportPath, "utf8"));
        if (Number(parsed?.version) !== 1) {
          throw collectorRuntimeError("待重报同行任务版本不兼容", "collector_runtime_pending_reports_invalid");
        }
        const reports = new Map();
        for (const item of Array.isArray(parsed?.reports) ? parsed.reports : []) {
          try {
            const report = normalizePendingCollectionReport(item);
            reports.set(pendingCollectionReportKey(report), report);
          } catch (error) {
            // 旧协议回报不能安全重放；只跳过该历史残留，不阻塞终端启动。
            if (error?.code === "SESSION_PROTOCOL_MISMATCH") continue;
            throw error;
          }
        }
        return reports;
      } catch (error) {
        if (error?.code === "ENOENT") return new Map();
        if (error?.name === "SyntaxError" || error?.code === "collector_runtime_invalid_pending_report") {
          throw collectorRuntimeError("待重报同行任务文件损坏，请检查采集终端目录", "collector_runtime_pending_reports_invalid");
        }
        throw error;
      }
    },

    async writePendingCollectionReports({ pendingReportPath, reports } = {}) {
      await writeJsonAtomically(pendingReportPath, {
        version: 1,
        reports: Array.from(reports.values()),
      });
    },

    async readPendingIdentityLookupReports({ pendingReportPath } = {}) {
      try {
        const parsed = JSON.parse(await fileSystem.readFile(pendingReportPath, "utf8"));
        if (Number(parsed?.version) !== 1) {
          throw collectorRuntimeError("待重报企业号查询版本不兼容", "collector_runtime_pending_identity_lookup_reports_invalid");
        }
        const reports = new Map();
        for (const item of Array.isArray(parsed?.reports) ? parsed.reports : []) {
          try {
            const report = normalizePendingIdentityLookupReport(item);
            reports.set(pendingIdentityLookupReportKey(report), report);
          } catch (error) {
            if (error?.code === "SESSION_PROTOCOL_MISMATCH") continue;
            throw error;
          }
        }
        return reports;
      } catch (error) {
        if (error?.code === "ENOENT") return new Map();
        if (error?.name === "SyntaxError" || error?.code === "collector_runtime_invalid_pending_identity_lookup_report") {
          throw collectorRuntimeError("待重报企业号查询文件损坏，请检查采集终端目录", "collector_runtime_pending_identity_lookup_reports_invalid");
        }
        throw error;
      }
    },

    async writePendingIdentityLookupReports({ pendingReportPath, reports } = {}) {
      await writeJsonAtomically(pendingReportPath, {
        version: 1,
        reports: Array.from(reports.values()),
      });
    },
  };
}

module.exports = { createCollectorRuntimeStorage };
