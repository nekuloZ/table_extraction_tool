const express = require("express");

function createCompetitorsRouter({ service }) {
  const router = express.Router();

  router.get("/profiles", async (req, res, next) => {
    try {
      res.json({ data: await service.listProfiles(req.query || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/sessions", async (req, res, next) => {
    try {
      res.json({ data: await service.listSessions(req.query || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/scrape-runs", async (req, res, next) => {
    try {
      res.json({ data: await service.listRuns(req.query || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/scrape-runs", async (req, res, next) => {
    try {
      res.status(201).json({ data: await service.createRun(req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/scrape-runs/claim", async (req, res, next) => {
    try {
      res.json({ data: await service.claimNextRun(req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/scrape-runs/:id/progress", async (req, res, next) => {
    try {
      res.json({
        data: await service.updateRunProgress(req.params.id, req.body || {}),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/scrape-runs/:id/complete", async (req, res, next) => {
    try {
      res.json({
        data: await service.completeRun(req.params.id, req.body || {}),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/scrape-runs/:id/fail", async (req, res, next) => {
    try {
      res.json({
        data: await service.markRunFailed(req.params.id, req.body || {}),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/import", async (req, res, next) => {
    try {
      res.status(201).json({ data: await service.importPayload(req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = {
  createCompetitorsRouter,
};
