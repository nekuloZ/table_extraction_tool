const express = require("express");

function createCaptureRouter({ service }) {
  const router = express.Router();

  router.get("/executors", async (req, res, next) => {
    try {
      res.json({ data: await service.listExecutors() });
    } catch (error) {
      next(error);
    }
  });

  router.post("/executors", async (req, res, next) => {
    try {
      res.status(201).json({ data: await service.registerExecutor(req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/executors/:id/heartbeat", async (req, res, next) => {
    try {
      res.json({
        data: await service.heartbeat({
          ...(req.body || {}),
          executorId: req.params.id,
        }),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/executors/:id/claim", async (req, res, next) => {
    try {
      res.json({
        data: await service.claimTask({
          ...(req.body || {}),
          executorId: req.params.id,
        }),
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/tasks", async (req, res, next) => {
    try {
      res.json({
        data: await service.listTasks({
          businessDate: req.query.date,
          targetType: req.query.targetType,
        }),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/tasks/material", async (req, res, next) => {
    try {
      res.status(201).json({
        data: await service.requestMaterialCapture(req.body || {}),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/tasks/:id/upload", async (req, res, next) => {
    try {
      res.status(201).json({
        data: await service.uploadTask({
          ...(req.body || {}),
          taskId: req.params.id,
        }),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/tasks/:id/fail", async (req, res, next) => {
    try {
      res.json({
        data: await service.failTask({
          ...(req.body || {}),
          taskId: req.params.id,
        }),
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = {
  createCaptureRouter,
};
