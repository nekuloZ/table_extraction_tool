const express = require("express");

function createBrowserSessionContainersRouter({ service }) {
  const router = express.Router();

  router.post("/binding-catalog", async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    try { res.json({ data: await service.listBindingCatalog(req.body || {}) }); }
    catch (error) { next(error); }
  });

  router.post("/register", async (req, res, next) => {
    try {
      const data = await service.registerInstallation(req.body || {});
      res.status(201).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/heartbeat", async (req, res, next) => {
    try {
      const data = await service.heartbeat(req.body || {});
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  // 仅采集终端调用：投影本机容器，不登记插件安装实例，也不创建数据连接。
  router.post("/terminal-containers/project", async (req, res, next) => {
    try {
      const data = await service.projectTerminalContainer(req.body || {});
      res.status(201).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.get("/upload-attempts", async (req, res, next) => {
    try {
      const data = await service.listUploadAttempts(req.query || {});
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.get("/account-target-rollout", async (_req, res, next) => {
    try {
      res.json({ data: await service.getAccountTargetRollout() });
    } catch (error) {
      next(error);
    }
  });

  router.post("/account-target-rollout", async (req, res, next) => {
    try {
      res.json({
        data: await service.setAccountTargetRolloutEnabled({
          enabled: req.body?.enabled,
        }),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/upload-attempts", async (req, res, next) => {
    try {
      const data = await service.recordUploadAttempt(req.body || {});
      res.status(201).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.get("/devices", async (req, res, next) => {
    try {
      const data = await service.listDevices();
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/devices/:deviceId/authorize", async (req, res, next) => {
    try {
      const data = await service.authorizeDevice({ deviceId: req.params.deviceId });
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/devices/:deviceId/revoke", async (req, res, next) => {
    try {
      const data = await service.revokeDevice({ deviceId: req.params.deviceId });
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/devices/:deviceId", async (req, res, next) => {
    try {
      const data = await service.deleteDevice({ deviceId: req.params.deviceId });
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.get("/connections", async (req, res, next) => {
    try {
      const data = await service.listConnections({
        includeSuperseded: String(req.query?.includeSuperseded || "") === "true",
      });
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.get("/connections/identity-audit", async (req, res, next) => {
    try {
      const data = await service.getConnectionIdentityAudit();
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/connection-identity-migrations/preview", async (req, res, next) => {
    try {
      const data = await service.previewConnectionIdentityMigrations(req.body || {});
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/connection-identity-migrations/apply", async (req, res, next) => {
    try {
      const data = await service.applyConnectionIdentityMigration(req.body || {});
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/connections", async (req, res, next) => {
    try {
      const data = await service.deleteConnection(req.query || {});
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/connections/owned", async (req, res, next) => {
    try {
      const data = await service.listConnectionsForDevice(req.body || {});
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/connections/reserve", async (req, res, next) => {
    try {
      const data = await service.reserveConnection(req.body || {});
      res.status(201).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/connections/reservations/cancel", async (req, res, next) => {
    try {
      const data = await service.cancelConnectionReservation(req.body || {});
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/connections", async (req, res, next) => {
    try {
      const data = await service.claimConnection(req.body || {});
      res.status(201).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/connections/lease", async (req, res, next) => {
    try {
      const data = await service.acquireConnectionLease(req.body || {});
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/connections/lease/release", async (req, res, next) => {
    try {
      res.json({ data: await service.releaseConnectionLease(req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/connections/page", async (req, res, next) => {
    try {
      const data = await service.updateConnectionPage(req.body || {});
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/connections/:connectionId/rebind", async (req, res, next) => {
    try {
      const data = await service.rebindConnectionIdentity({
        ...(req.body || {}),
        connectionId: req.params.connectionId,
      });
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/connections/unbind", async (req, res, next) => {
    try {
      const data = await service.unbindConnection(req.body || {});
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = {
  createBrowserSessionContainersRouter,
};
