const express = require("express");

function createQianchuanMaterialsRouter({ service, captureService = null }) {
  const router = express.Router();

  router.get("/assets", async (req, res, next) => {
    try {
      res.json({
        data: await service.listAssets(req.query || {}),
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/", async (req, res, next) => {
    try {
      res.json({
        data: await service.listBySheetId(req.query.qianchuanDataSheetId),
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/tasks", async (req, res, next) => {
    try {
      if (captureService) {
        await captureService.ensureMaterialTasksForDate(req.query.date);
      }
      res.json({
        data: await service.listCaptureTasks(req.query.date),
      });
    } catch (error) {
      next(error);
    }
  });

  router.put("/links", async (req, res, next) => {
    try {
      res.json({
        data: await service.saveMaterialLink(req.body || {}),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/tasks", async (req, res, next) => {
    try {
      const task = await service.createCaptureTask(req.body || {});
      res.status(201).json({ data: task });
    } catch (error) {
      next(error);
    }
  });

  router.post("/import", async (req, res, next) => {
    try {
      const result = await service.importMaterials(req.body || {});
      res.status(201).json({ data: result });
    } catch (error) {
      next(error);
    }
  });

  router.post("/tasks/:token/upload", async (req, res, next) => {
    try {
      const result = await service.uploadByToken(req.params.token, req.body || {});
      res.status(201).json({ data: result });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = {
  createQianchuanMaterialsRouter,
};
