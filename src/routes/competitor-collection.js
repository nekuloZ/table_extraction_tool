const express = require("express");

function createCompetitorCollectionRouter({ service, readModel = null }) {
  const router = express.Router();

  router.get("/dashboard", async (req, res, next) => {
    try {
      if (!readModel) throw new Error("dashboard read model unavailable");
      res.json({ data: await readModel.dashboard(req.query || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/access-accounts", async (req, res, next) => {
    try {
      res.json({ data: await service.listAccessAccounts() });
    } catch (error) {
      next(error);
    }
  });

  router.post("/access-accounts", async (req, res, next) => {
    try {
      res.status(201).json({ data: await service.createAccessAccount(req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/access-accounts/:id", async (req, res, next) => {
    try {
      res.json({ data: await service.updateAccessAccount(req.params.id, req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/sessions", async (req, res, next) => {
    try {
      res.json({ data: await service.listSessions() });
    } catch (error) {
      next(error);
    }
  });

  // 终端专用投影：设备凭据校验发生在 service；Web 不经由此接口创建/重绑会话。
  router.post("/terminal/sessions/project", async (req, res, next) => {
    try {
      res.status(201).json({ data: await service.projectTerminalSession(req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/sessions", async (req, res, next) => {
    try {
      res.status(201).json({ data: await service.registerSession(req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/sessions/:id", async (req, res, next) => {
    try {
      res.json({ data: await service.updateSession(req.params.id, req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  // 仅由已授权的本机采集终端在成功清理独立容器后调用。expectedContainerId
  // 防止旧容器的延迟退役事件误伤已经重绑的新容器。
  router.post("/sessions/:id/retire", async (req, res, next) => {
    try {
      res.json({
        data: await service.retireSession({
          ...(req.body || {}),
          collectionSessionId: req.params.id,
        }),
      });
    } catch (error) {
      next(error);
    }
  });

  // 仅由已绑定的本机采集终端调用：不传 Cookie，只回传页面是否仍处于登录态。
  router.post("/sessions/:id/validation", async (req, res, next) => {
    try {
      res.json({
        data: await service.reportSessionValidation({
          ...(req.body || {}),
          collectionSessionId: req.params.id,
        }),
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/targets", async (req, res, next) => {
    try {
      res.json({
        data: await service.listWatchTargets({ includeDeleted: req.query.includeDeleted === "true" }),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/targets", async (req, res, next) => {
    try {
      res.status(201).json({ data: await service.createWatchTarget(req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/targets/:id", async (req, res, next) => {
    try {
      res.json({ data: await service.updateWatchTarget(req.params.id, req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/targets/:id", async (req, res, next) => {
    try {
      res.json({ data: await service.deleteWatchTarget(req.params.id) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/runs", async (req, res, next) => {
    try {
      res.json({ data: await service.listRuns(req.query || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/events", async (req, res, next) => {
    try {
      res.json({ data: await service.listRunEvents(req.query || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/health", async (req, res, next) => {
    try {
      res.json({ data: await service.listDailyHealth(req.query || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/targets/:id/manual-runs", async (req, res, next) => {
    try {
      res.status(201).json({ data: await service.createManualRun(req.params.id) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/runs/claim", async (req, res, next) => {
    try {
      res.json({ data: await service.claimNextRun(req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/runs/:id/complete", async (req, res, next) => {
    try {
      res.json({ data: await service.completeRun(req.params.id, req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/runs/:id/fail", async (req, res, next) => {
    try {
      res.json({ data: await service.failRun(req.params.id, req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/runs/:id/progress", async (req, res, next) => {
    try {
      res.json({ data: await service.reportRunProgress(req.params.id, req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/maintenance/evidence-retention", async (req, res, next) => {
    try {
      res.json({ data: await service.clearExpiredEvidence(req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = {
  createCompetitorCollectionRouter,
};
