const express = require("express");

function createCaptureLabRouter({ service }) {
  const router = express.Router();

  router.get("/runs", async (req, res, next) => {
    try {
      res.json({
        data: await service.listRuns({ limit: req.query.limit }),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/runs", async (req, res, next) => {
    try {
      res.status(201).json({
        data: await service.recordRun(req.body || {}),
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/runs/:id", async (req, res, next) => {
    try {
      res.json({
        data: await service.getRun(req.params.id),
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = {
  createCaptureLabRouter,
};
