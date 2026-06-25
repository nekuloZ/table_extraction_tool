const path = require("node:path");
const express = require("express");
const helmet = require("helmet");

function createApp({
  config,
  snapshotRouter,
  scheduleRouter,
  liveDataSheetRouter,
  liveComparisonRouter,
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

  app.get("/health", async (req, res, next) => {
    try {
      const dependencies = healthCheck ? await healthCheck() : {};
      res.json({ status: "ok", dependencies });
    } catch (error) {
      next(error);
    }
  });

  if (snapshotRouter) {
    app.use("/api/snapshots", snapshotRouter);
  }
  if (scheduleRouter) {
    app.use("/api/schedules", scheduleRouter);
  }
  if (liveDataSheetRouter) {
    app.use("/api/live-data-sheets", liveDataSheetRouter);
  }
  if (liveComparisonRouter) {
    app.use("/api/live-comparison", liveComparisonRouter);
  }

  const publicDir = path.resolve(__dirname, "..", "public");
  const pagePath = path.resolve(__dirname, "..", "code.html");
  const schedulePagePath = path.resolve(
    __dirname,
    "..",
    "schedule.html"
  );
  const streamersPagePath = path.resolve(
    __dirname,
    "..",
    "streamers.html"
  );
  const comparisonPagePath = path.resolve(
    __dirname,
    "..",
    "comparison.html"
  );
  const echartsPath = path.resolve(
    __dirname,
    "..",
    "node_modules",
    "echarts",
    "dist",
    "echarts.min.js"
  );
  app.use(express.static(publicDir));
  app.get("/echarts.min.js", (req, res) => {
    res.sendFile(echartsPath, { dotfiles: "allow" });
  });
  app.get("/", (req, res) => {
    res.sendFile(pagePath, { dotfiles: "allow" });
  });
  app.get("/code.html", (req, res) => {
    res.sendFile(pagePath, { dotfiles: "allow" });
  });
  app.get(["/schedule", "/schedule.html"], (req, res) => {
    res.sendFile(schedulePagePath, { dotfiles: "allow" });
  });
  app.get(["/streamers", "/streamers.html"], (req, res) => {
    res.sendFile(streamersPagePath, { dotfiles: "allow" });
  });
  app.get("/live-comparison", (req, res) => {
    res.sendFile(comparisonPagePath, { dotfiles: "allow" });
  });
  app.get("/live-data", (req, res) => {
    res.sendFile(pagePath, { dotfiles: "allow" });
  });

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
