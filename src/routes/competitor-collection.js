const express = require("express");

function createCompetitorCollectionRouter({ service, readModel = null }) {
  const router = express.Router();

  router.get("/avatars/:profileUid", async (req, res, next) => {
    try {
      const image = await service.getProfileAvatar(req.params.profileUid);
      res.set({ "Content-Type": image.contentType, "Cache-Control": "private, no-cache",
        "X-Content-Type-Options": "nosniff" });
      res.send(image.buffer);
    } catch (error) { next(error); }
  });

  router.post("/profile-confirmations", async (req, res, next) => {
    try {
      res.status(201).json({ data: await service.createNewProfileConfirmation(req.body || {}) });
    } catch (error) { next(error); }
  });

  router.post("/targets/confirmed", async (req, res, next) => {
    try {
      const body = req.body || {};
      if (!body.target || !body.confirmation || Object.keys(body).some(key => !["target", "confirmation"].includes(key))) {
        return res.status(400).json({ error: "需要目标信息和确认结果引用" });
      }
      res.status(201).json({ data: await service.createWatchTargetFromConfirmation(body.target, body.confirmation) });
    } catch (error) { next(error); }
  });

  router.post("/targets/:id/profile-confirmations", async (req, res, next) => {
    try {
      res.status(201).json({ data: await service.createTargetProfileConfirmation(req.params.id, req.body || {}) });
    } catch (error) { next(error); }
  });

  router.post("/targets/:id/profile", async (req, res, next) => {
    try {
      res.json({ data: await service.saveTargetProfile(req.params.id, req.body || {}) });
    } catch (error) { next(error); }
  });

  router.get("/dashboard", async (req, res, next) => {
    try {
      if (!readModel) throw new Error("dashboard read model unavailable");
      res.json({ data: await readModel.dashboard(req.query || {}) });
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

  router.post("/identity-lookups", async (req, res, next) => {
    try {
      res.status(201).json({ data: await service.createIdentityLookup(req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/identity-lookups/:id", async (req, res, next) => {
    try {
      res.json({ data: await service.getIdentityLookup(req.params.id) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/identity-lookups/claim", async (req, res, next) => {
    try {
      res.json({ data: await service.claimNextIdentityLookup(req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/identity-lookups/:id/complete", async (req, res, next) => {
    try {
      res.json({ data: await service.completeIdentityLookup(req.params.id, req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/identity-lookups/:id/fail", async (req, res, next) => {
    try {
      res.json({ data: await service.failIdentityLookup(req.params.id, req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  // 平台目录可复用，不代表工作台目录状态可匿名读取。凭据只放 POST body。
  router.get("/platform-category-catalog", (_req, res) => {
    res.set({ Allow: "POST", "Cache-Control": "no-store" }).status(405).json({
      code: "TERMINAL_CATEGORY_AUTH_REQUIRED",
      error: "请升级采集终端，使用设备凭据读取平台类目目录状态",
    });
  });
  router.post("/platform-category-catalog", async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    try {
      res.json({ data: await service.getPlatformCategoryCatalogStatus(req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  // 创建抽屉只在选中会话后读取目录交集；会话列表始终保持轻量，避免 10 秒
  // 摘要轮询把完整类目树重复拉回浏览器。
  router.get("/sessions/:id/categories", async (req, res, next) => {
    try {
      res.json({ data: await service.getSessionCategoryCatalog(req.params.id) });
    } catch (error) {
      next(error);
    }
  });

  // 终端专用投影：设备凭据校验发生在 service；Web 不经由此接口创建/重绑会话。
  router.post("/terminal/sessions/heartbeat", async (req, res, next) => {
    try {
      res.json({ data: await service.heartbeatTerminalSession(req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/terminal/sessions/project", async (req, res, next) => {
    try {
      res.status(201).json({ data: await service.projectTerminalSession(req.body || {}) });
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

  router.get("/targets/:id/runs", async (req, res, next) => {
    try {
      res.json({ data: await service.listTargetRuns(req.params.id, req.query || {}) });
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

  router.post("/runs/:id/retry-projection", async (req, res, next) => {
    try {
      res.json({ data: await service.retryProjection(req.params.id) });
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
