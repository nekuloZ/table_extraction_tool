const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const {
  executableSource,
  getCollectorSystemInfo,
} = require("../desktop/collector/system-info");

test("系统信息会标记从 worktree 启动的终端，并展示采集协议和本机插件版本", async () => {
  const agentRoot = "C:\\Users\\operator\\AppData\\Local\\BrowserSessionAgent";
  const info = await getCollectorSystemInfo({
    app: {
      isPackaged: true,
      getVersion: () => "1.0.14",
      getPath: () => "E:\\repo\\.worktrees\\legacy\\直播工作台采集终端.exe",
    },
    agentRoot,
    resourcesPath: "E:\\repo\\resources",
    runtimeStatus: {
      status: "running",
      apiBaseUrl: "https://workbench.example.com",
      lastPollAt: "2026-08-10T09:00:00.000Z",
      pendingTerminalSessionOutbox: 1,
      pendingCollectionReports: [{ id: "pending-1" }],
      collectionReportConflicts: [{ id: "conflict-1" }],
    },
    fileSystem: {
      async readFile(file) {
        if (file === path.join(agentRoot, "VERSION.txt")) return "3.6.35\n";
        if (file === path.join(agentRoot, "extension", "manifest.json")) {
          return JSON.stringify({ version: "0.2.22" });
        }
        const error = new Error("not found");
        error.code = "ENOENT";
        throw error;
      },
    },
    now: () => new Date("2026-08-10T09:01:00.000Z"),
  });

  assert.equal(info.terminal.version, "1.0.14");
  assert.equal(info.terminal.source.code, "worktree");
  assert.equal(info.browserSessionAgent.version, "3.6.35");
  assert.equal(info.browserSessionAgent.extensionVersion, "0.2.22");
  assert.equal(info.collection.protocolVersion, 3);
  assert.equal(info.collection.status, "connected");
  assert.equal(info.collection.pendingCollectionReports, 1);
  assert.equal(info.collection.collectionReportConflicts, 1);
  assert.match(info.warnings[0].message, /worktree/);
  assert.ok(info.warnings.some((warning) => warning.code === "collection_report_conflict"));
});

test("已打包且不在 worktree 的终端被标记为发布安装包", () => {
  assert.deepEqual(
    executableSource("C:\\Program Files\\直播工作台采集终端\\直播工作台采集终端.exe", true),
    { code: "installed", label: "发布安装包", warning: null }
  );
});
