const path = require("node:path");
const express = require("express");
const helmet = require("helmet");
const { createAuditContext } = require("./collaboration/audit-context");

function createApp({
  config,
  snapshotRouter,
  scheduleRouter,
  liveDataSheetRouter,
  qianchuanDataSheetRouter,
  qianchuanMaterialsRouter,
  qianchuanPlansRouter,
  captureRouter,
  captureLabRouter,
  liveMonitorRouter,
  browserSessionContainerRouter,
  liveComparisonRouter,
  competitorsRouter,
  quickRepliesRouter,
  collaborationEventsRouter,
  healthCheck,
} = {}) {
  const app = express();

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
  app.use(express.json({ limit: "1mb" }));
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
  if (liveDataSheetRouter) {
    app.use("/api/live-data-sheets", liveDataSheetRouter);
  }
  if (qianchuanDataSheetRouter) {
    app.use("/api/qianchuan-data-sheets", qianchuanDataSheetRouter);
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
  if (competitorsRouter) {
    app.use("/api/competitors", competitorsRouter);
  }
  if (quickRepliesRouter) {
    app.use("/api/quick-replies", quickRepliesRouter);
  }

  const publicDir = path.resolve(__dirname, "..", "public");
  const dashboardPath = path.resolve(
    __dirname,
    "..",
    "frontend",
    "dashboard",
    "dist"
  );
  const dashboardIndex = path.join(dashboardPath, "index.html");

  app.use(express.static(publicDir));

  const spaRoutes = [
    "/",
    "/code.html",
    "/schedule",
    "/schedule.html",
    "/streamers",
    "/streamers.html",
    "/live-data",
    "/live-comparison",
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
    app.get(route, (req, res) => {
      res.sendFile(dashboardIndex, { dotfiles: "allow" });
    });
  }
  app.get(/^\/streamers\/.+$/, (req, res) => {
    res.sendFile(dashboardIndex, { dotfiles: "allow" });
  });
  app.get(/^\/live-comparison\/session\/.+$/, (req, res) => {
    res.sendFile(dashboardIndex, { dotfiles: "allow" });
  });
  app.use(express.static(dashboardPath));

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (!error.status || error.status >= 500) console.error(error);
    res.status(error.status || 500).json({
      error: error.expose ? error.message : "Internal server error",
    });
  });

  return app;
}

module.exports = {
  createApp,
};
