const express = require("express");

function createScheduleSharesRouter({ service }) {
  if (!service) throw new Error("schedule shares router requires service");
  const router = express.Router();

  router.post("/", async (req, res, next) => {
    try {
      res.status(201).json({ data: await service.create(req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/", async (req, res, next) => {
    try {
      res.json({ data: await service.list(req.query || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/readiness", async (req, res, next) => {
    try {
      res.json({ data: await service.readiness(req.query || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:recordId", async (req, res, next) => {
    try {
      res.json({ data: await service.get(req.params.recordId) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/:recordId/retry", async (req, res, next) => {
    try {
      res.json({ data: await service.retry(req.params.recordId, req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/:recordId/revoke", async (req, res, next) => {
    try {
      res.json({ data: await service.revoke(req.params.recordId, req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = {
  createScheduleSharesRouter,
};
