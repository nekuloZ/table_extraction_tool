const path = require("node:path");
const express = require("express");
const helmet = require("helmet");

function createApp({ config, snapshotRouter } = {}) {
  const app = express();

  app.set("trust proxy", config?.trustProxy ?? false);
  app.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: "cross-origin" },
    })
  );
  app.use(express.json({ limit: "1mb" }));

  app.get("/health", (req, res) => {
    res.json({ status: "ok" });
  });

  if (snapshotRouter) {
    app.use("/api/snapshots", snapshotRouter);
  }

  const publicDir = path.join(__dirname, "..", "public");
  const legacyDir = path.join(__dirname, "..");
  app.use(express.static(publicDir));
  app.use(express.static(legacyDir));
  app.get("/", (req, res) => {
    res.sendFile(path.join(legacyDir, "code.html"));
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    console.error(error);
    res.status(error.status || 500).json({
      error: error.expose ? error.message : "Internal server error",
    });
  });

  return app;
}

module.exports = {
  createApp,
};
