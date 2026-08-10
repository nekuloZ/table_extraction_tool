const fsPromises = require("node:fs/promises");
const path = require("node:path");

const {
  defaultBrowserSessionAgentRoot,
  readBrowserSessionExtensionVersion,
} = require("../../scripts/browser-session-agent");
const { COLLECTION_SESSION_PROTOCOL_VERSION } = require("./collector-runtime");

function normalizeText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function executableSource(executablePath, isPackaged) {
  const normalizedPath = normalizeText(executablePath).replace(/\\/g, "/").toLowerCase();
  if (normalizedPath.includes("/.worktrees/")) {
    return {
      code: "worktree",
      label: "开发 worktree",
      warning: "当前终端从开发 worktree 启动，不是发布安装包。请关闭后从最新安装包重新启动。",
    };
  }
  if (isPackaged) return { code: "installed", label: "发布安装包", warning: null };
  return { code: "development", label: "开发运行", warning: null };
}

async function readVersionFile(filePath, fileSystem = fsPromises) {
  try {
    return normalizeText(await fileSystem.readFile(filePath, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return "";
    throw error;
  }
}

async function getCollectorSystemInfo({
  app,
  runtimeStatus = {},
  agentRoot = defaultBrowserSessionAgentRoot(),
  executablePath = app?.getPath?.("exe") || process.execPath,
  resourcesPath = process.resourcesPath,
  isPackaged = Boolean(app?.isPackaged),
  fileSystem = fsPromises,
  now = () => new Date(),
} = {}) {
  const terminalVersion = normalizeText(app?.getVersion?.()) || "未确认";
  const source = executableSource(executablePath, isPackaged);
  const [agentVersion, extensionVersion] = await Promise.all([
    readVersionFile(path.join(agentRoot, "VERSION.txt"), fileSystem),
    readBrowserSessionExtensionVersion(path.join(agentRoot, "extension"), fileSystem),
  ]);
  const warnings = [];
  if (source.warning) warnings.push({ code: "terminal_worktree", message: source.warning });
  if (!agentVersion) {
    warnings.push({
      code: "browser_session_agent_version_unknown",
      message: "浏览器会话代理没有版本文件，无法确认其是否为最新版本。请运行最新代理安装包中的 install-browser-session-agent.cmd。",
    });
  }
  if (!extensionVersion) {
    warnings.push({
      code: "browser_session_extension_version_unknown",
      message: "未检测到已安装的页面采集插件版本。请在浏览器扩展管理页确认插件已安装并重新加载。",
    });
  }
  if (runtimeStatus.status !== "running") {
    warnings.push({
      code: "terminal_not_running",
      message: "采集终端尚未连接工作台，定时任务无法由本机领取。",
    });
  }
  if (runtimeStatus.lastError?.message && runtimeStatus.lastError?.code !== "collection_report_conflict") {
    warnings.push({
      code: "terminal_runtime_error",
      message: `终端最近一次错误：${normalizeText(runtimeStatus.lastError.message)}`,
    });
  }
  const collectionReportConflicts = Array.isArray(runtimeStatus.collectionReportConflicts)
    ? runtimeStatus.collectionReportConflicts.length
    : 0;
  if (collectionReportConflicts) {
    warnings.push({
      code: "collection_report_conflict",
      message: `有 ${collectionReportConflicts} 条采集结果与服务端最终状态冲突，已停止自动重试，等待人工核对。`,
    });
  }
  return {
    checkedAt: now().toISOString(),
    terminal: {
      version: terminalVersion,
      executablePath: normalizeText(executablePath),
      resourcesPath: normalizeText(resourcesPath),
      source,
    },
    browserSessionAgent: {
      version: agentVersion || null,
      extensionVersion: extensionVersion || null,
      rootPath: agentRoot,
    },
    collection: {
      protocolVersion: COLLECTION_SESSION_PROTOCOL_VERSION,
      workbenchUrl: normalizeText(runtimeStatus.apiBaseUrl) || null,
      status: runtimeStatus.status === "running" ? "connected" : "disconnected",
      lastPollAt: runtimeStatus.lastPollAt || null,
      pendingTerminalSessionOutbox: Number(runtimeStatus.pendingTerminalSessionOutbox) || 0,
      pendingCollectionReports: Array.isArray(runtimeStatus.pendingCollectionReports)
        ? runtimeStatus.pendingCollectionReports.length
        : 0,
      collectionReportConflicts,
    },
    warnings,
  };
}

module.exports = {
  executableSource,
  getCollectorSystemInfo,
  readVersionFile,
};
