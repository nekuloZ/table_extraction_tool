const path = require("node:path");
const { readFile } = require("node:fs/promises");
const express = require("express");
const helmet = require("helmet");
const { createAuditContext } = require("./collaboration/audit-context");
const { isCollectorRequest } = require("./auth/collector-request");

function createApp({
  config,
  employeeAuthRouter,
  employeeAccess,
  snapshotRouter,
  scheduleRouter,
  scheduleShareRouter,
  scheduleSheetSyncRouter,
  liveDataSheetRouter,
  pluginSheetAccessRouter,
  qianchuanDataSheetRouter,
  sheetPendingMessagesRouter,
  qianchuanMaterialsRouter,
  qianchuanPlansRouter,
  captureRouter,
  captureLabRouter,
  liveMonitorRouter,
  browserSessionContainerRouter,
  liveComparisonRouter,
  accountBenchmarkRouter,
  streamerComparisonRouter,
  competitorsRouter,
  quickRepliesRouter,
  collaborationEventsRouter,
  healthCheck,
} = {}) {
  const app = express();
  const dashboardPath = path.resolve(__dirname, "..", "frontend", "dashboard", "dist");
  const dashboardIndex = path.join(dashboardPath, "index.html");
  if (employeeAccess && !employeeAuthRouter) throw new Error("employeeAccess requires employeeAuthRouter");
  // Same runtime switch as the server guard; no separate browser build flag.
  const serveDashboard = async (req, res, next) => {
    if (!employeeAccess) return res.sendFile(dashboardIndex, { dotfiles: "allow" });
    try {
      const html = await readFile(dashboardIndex, "utf8");
      res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
      res.type("html").send(html.replace(/<head>/i, '<head><meta name="workbench-employee-auth" content="enabled">'));
    } catch (error) { next(error); }
  };

  app.set("trust proxy", config?.trustProxy ?? false);
  app.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: "cross-origin" },
      crossOriginOpenerPolicy: false,
      originAgentCluster: false,
    })
  );
  // Auth owns parsing/error handling so authorization query/cookies never reach generic error logging.
  // Production composition is intentionally deferred until business and machine guards are ready.
  if (employeeAuthRouter) app.use("/api/auth", employeeAuthRouter);
  if (employeeAccess) {
    // Public handlers serve only explicit build artifacts, never the legacy public directory.
    const servePublicFile = filename => (req, res) => {
      res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
      res.sendFile(path.join(dashboardPath, filename), { dotfiles: 'allow' }, error => {
        if (error && !res.headersSent) res.status(404).end();
      });
    };
    app.get('/login', serveDashboard);
    app.get('/theme-init.js', servePublicFile('theme-init.js'));
    const buildAssets = express.static(path.join(dashboardPath, 'assets'), { index: false, redirect: false, dotfiles: 'deny', fallthrough: false });
    app.use('/assets', (req, res, next) => {
      if (!['GET', 'HEAD'].includes(req.method) || !/^\/[A-Za-z0-9_-]+\.(?:js|css|woff2?|ttf)$/.test(req.path)) return res.status(404).end();
      buildAssets(req, res, () => { if (!res.headersSent) res.status(404).end(); });
    });
    app.get('/health', async (req, res) => {
      res.set('Cache-Control', 'no-store');
      try { if (healthCheck) await healthCheck(); res.json({ status: 'ok' }); }
      catch { res.status(503).json({ status: 'unavailable' }); }
    });
    // Collectors keep their existing device/task authentication downstream.
    // Employee cookies (including expired ones) must not gate those requests.
    app.use((req, res, next) =>
      isCollectorRequest(req) ? next() : employeeAccess(req, res, next)
    );
  }
  // 精选联盟完整类目目录由终端一次性归一化后上传。该公共快照会超过默认
  // 1 MB，而普通业务接口仍只接受 JSON；将上限收敛为当前目录快照所需的 3 MB。
  app.use(express.json({ limit: "3mb" }));
  app.use((req, res, next) => {
    req.collaborationAudit = createAuditContext(
      req,
      config?.collaborationAuditSecret
    );
    next();
  });

  app.get("/health", async (req, res, next) => {
    try {
      const dependencies = healthCheck ? await healthCheck() : {};
      res.json({ status: "ok", dependencies });
    } catch (error) {
      next(error);
    }
  });

  if (collaborationEventsRouter) {
    app.use("/api/events", collaborationEventsRouter);
  }
  if (snapshotRouter) {
    app.use("/api/snapshots", snapshotRouter);
  }
  if (scheduleRouter) {
    app.use("/api/schedules", scheduleRouter);
  }
  if (scheduleShareRouter) {
    app.use("/api/schedule-shares", scheduleShareRouter);
  }
  if (scheduleSheetSyncRouter) {
    app.use("/api/schedule-sheet-sync", scheduleSheetSyncRouter);
  }
  if (liveDataSheetRouter) {
    // Employee gate (when enabled) must explicitly classify these machine routes.
    app.use("/api/live-data-sheets", liveDataSheetRouter);
  }
  if (pluginSheetAccessRouter) app.use("/api/plugin-sheet-access", pluginSheetAccessRouter);
  if (qianchuanDataSheetRouter) {
    app.use("/api/qianchuan-data-sheets", qianchuanDataSheetRouter);
  }
  if (sheetPendingMessagesRouter) {
    app.use("/api/data-sheet-pending-messages", sheetPendingMessagesRouter);
  }
  if (qianchuanMaterialsRouter) {
    app.use("/api/qianchuan-materials", qianchuanMaterialsRouter);
  }
  if (qianchuanPlansRouter) {
    app.use("/api/qianchuan-plans", qianchuanPlansRouter);
  }
  if (captureRouter) {
    app.use("/api/capture", captureRouter);
  }
  if (captureLabRouter) {
    app.use("/api/capture-lab", captureLabRouter);
  }
  if (liveMonitorRouter) {
    app.use("/api/live-monitor", liveMonitorRouter);
  }
  if (browserSessionContainerRouter) {
    app.use("/api/browser-sessions", browserSessionContainerRouter);
  }
  if (liveComparisonRouter) {
    app.use("/api/live-comparison", liveComparisonRouter);
  }
  if (streamerComparisonRouter) {
    app.use("/api/streamer-comparison", streamerComparisonRouter);
  }
  if (accountBenchmarkRouter) {
    app.use("/api/account-benchmark", accountBenchmarkRouter);
  }
  if (competitorsRouter) {
    app.use("/api/competitors", competitorsRouter);
  }
  if (quickRepliesRouter) {
    app.use("/api/quick-replies", quickRepliesRouter);
  }

  const publicDir = path.resolve(__dirname, "..", "public");

  if (employeeAccess) app.get('/index.html', serveDashboard);
  app.use(express.static(publicDir));

  const spaRoutes = [
    "/login",
    "/",
    "/code.html",
    "/schedule",
    "/schedule.html",
    "/streamers",
    "/streamers.html",
    "/live-data",
    "/live-comparison",
    "/streamer-comparison",
    "/account-benchmark",
    "/qianchuan-data",
    "/qianchuan-data.html",
    "/qianchuan-materials",
    "/qianchuan-plans",
    "/qianchuan-materials/live-room",
    "/qianchuan-materials/material",
    "/competitors",
    "/browser-sessions",
    "/browser-session-pair",
    "/comment-analysis",
  ];
  for (const route of spaRoutes) {
    app.get(route, serveDashboard);
  }
  app.get(/^\/streamers\/.+$/, serveDashboard);
  app.use(express.static(dashboardPath));

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (!error.status || error.status >= 500) console.error(error);
    res.status(error.status || 500).json({
      error: error.expose ? error.message : "Internal server error",
      // 终端需要可判定的失败码来决定是否重试，不能把 body-parser 等边界
      // 错误全部压扁成 collector_runtime_api_rejected。
      ...(error.code || error.type ? { code: error.code || error.type } : {}),
      ...(error.expose && error.details !== undefined
        ? { details: error.details }
        : {}),
    });
  });

  return app;
}

module.exports = {
  createApp,
};
