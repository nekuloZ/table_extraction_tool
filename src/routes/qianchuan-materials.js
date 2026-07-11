const express = require("express");
const { notifyMutation } = require("../collaboration/route-mutation");

function createQianchuanMaterialsRouter({ service, captureService = null, collaboration = null }) {
  const router = express.Router();

  async function notify(req, data, operation, resourceId) {
    await notifyMutation({
      collaboration,
      request: req,
      data,
      resourceType: "qianchuan_material",
      operation,
      topics: ["qianchuan-materials", "comparison"],
      changedFields: ["materials"],
      resourceId,
    });
  }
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
      const data = await service.saveMaterialLink(req.body || {});
      await notify(req, data, "save_link", req.body?.qianchuanDataSheetId);
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/tasks", async (req, res, next) => {
    try {
      const task = await service.createCaptureTask(req.body || {});
      await notify(req, task, "create_task", task.id);
      res.status(201).json({ data: task });
    } catch (error) {
      next(error);
    }
  });

  router.post("/import", async (req, res, next) => {
    try {
      const result = await service.importMaterials(req.body || {});
      await notify(req, result, "import", req.body?.qianchuanDataSheetId);
      res.status(201).json({ data: result });
    } catch (error) {
      next(error);
    }
  });

  router.post("/tasks/:token/upload", async (req, res, next) => {
    try {
      const result = await service.uploadByToken(req.params.token, req.body || {});
      await notify(req, result, "upload", req.params.token);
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
