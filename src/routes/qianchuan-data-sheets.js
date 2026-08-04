const express = require("express");
const rateLimit = require("express-rate-limit");
const multer = require("multer");
const { notifyMutation } = require("../collaboration/route-mutation");

function uploadError(message) {
  const error = new Error(message);
  error.status = 400;
  error.expose = true;
  return error;
}

function parseAutoUploadPayload(body = {}) {
  if (!body.payload) return body;
  try {
    return JSON.parse(body.payload);
  } catch {
    throw uploadError("截图上传 payload 不是有效 JSON");
  }
}

function createQianchuanDataSheetsRouter({
  service,
  autoUploadService,
  structuredImportService = null,
  config,
  collaboration = null,
}) {
  const router = express.Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      files: 1,
      fileSize: config.maxUploadBytes,
    },
    fileFilter(req, file, callback) {
      if (!["image/png", "image/jpeg"].includes(file.mimetype)) {
        callback(uploadError("仅支持 PNG 或 JPEG 图片"));
        return;
      }
      callback(null, true);
    },
  });
  const uploadLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: config.uploadRateLimit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "上传过于频繁，请稍后再试" },
  });

  async function notify(req, data, operation, changedFields = []) {
    await notifyMutation({
      collaboration,
      request: req,
      data,
      resourceType: "qianchuan_data_sheet",
      operation,
      topics: ["qianchuan-data", "qianchuan-materials", "comparison"],
      changedFields,
    });
  }
  router.get("/", async (req, res, next) => {
    try {
      res.json({ data: await service.listDay(req.query.date) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/schedule/:scheduleEntryId/structured-import", async (req, res, next) => {
    try {
      if (!structuredImportService) {
        const error = new Error("Structured Qianchuan dashboard import is unavailable");
        error.status = 503;
        error.expose = true;
        throw error;
      }
      const data = await structuredImportService.importSchedule(
        req.params.scheduleEntryId,
        req.body || {}
      );
      await notify(req, data.sheet, "structured_import", ["rawMetrics"]);
      res.status(data.idempotent ? 200 : 201).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/:id/structured-import", async (req, res, next) => {
    try {
      if (!structuredImportService) {
        const error = new Error("Structured Qianchuan dashboard import is unavailable");
        error.status = 503;
        error.expose = true;
        throw error;
      }
      const data = await structuredImportService.importSheet(req.params.id, req.body || {});
      await notify(req, data.sheet, "structured_import", ["rawMetrics"]);
      res.status(data.idempotent ? 200 : 201).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:id/dashboard-captures", async (req, res, next) => {
    try {
      if (!structuredImportService?.listSheetEvidence) {
        const error = new Error("Structured Qianchuan dashboard evidence is unavailable");
        error.status = 503;
        error.expose = true;
        throw error;
      }
      res.json({ data: await structuredImportService.listSheetEvidence(req.params.id) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      res.json({ data: await service.get(req.params.id) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:id/snapshots", async (req, res, next) => {
    try {
      res.json({
        data: await service.listSnapshots(req.params.id, {
          includeAdjacentDays:
            req.query.includeAdjacentDays === "1" ||
            req.query.includeAdjacentDays === "true",
        }),
      });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/:id/current-snapshot", async (req, res, next) => {
    try {
      const data = await service.setCurrentSnapshot(req.params.id, req.body);
      await notify(req, data, "set_snapshot", ["currentSnapshotId"]);
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/:id/snapshots/:snapshotId/ocr", async (req, res, next) => {
    try {
      const data = await service.rerunSnapshotOcr(
        req.params.id,
        req.params.snapshotId
      );
      await notify(req, data, "rerun_ocr", ["rawMetrics"]);
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post(
    "/auto-upload",
    uploadLimiter,
    upload.single("image"),
    async (req, res, next) => {
      try {
        if (!autoUploadService?.upload) {
          const error = new Error("千川数据单自动上传服务未启用");
          error.status = 503;
          error.expose = true;
          throw error;
        }
        const data = await autoUploadService.upload(parseAutoUploadPayload(req.body), {
          file: req.file,
          sourceIp: req.ip,
        });
        await notify(req, data, "auto_upload", ["rawMetrics"]);
        res.status(data.status === "attached" ? 201 : 202).json({ data });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/:id/upload",
    uploadLimiter,
    upload.single("image"),
    async (req, res, next) => {
      try {
        const data = await service.upload(req.params.id, {
          file: req.file,
          sourceIp: req.ip,
        });
        await notify(req, data, "upload", ["rawMetrics"]);
        res.status(201).json({ data });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post("/:id/import", async (req, res, next) => {
    try {
      const data = await service.importMetrics(req.params.id, {
        metrics: req.body.metrics,
      });
      await notify(req, data, "import_metrics", ["rawMetrics"]);
      res.status(201).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/:id/confirm", async (req, res, next) => {
    try {
      const data = await service.confirm(req.params.id, req.body);
      await notify(req, data, "confirm", ["rawMetrics", "finalMetrics"]);
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/:id/reset", async (req, res, next) => {
    try {
      const data = await service.reset(req.params.id);
      await notify(req, data, "reset", ["status", "rawMetrics"]);
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/:id/context", async (req, res, next) => {
    try {
      const data = await service.updateContext(req.params.id, req.body);
      await notify(req, data, "update_context", ["context"]);
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/:id/continuation", async (req, res, next) => {
    try {
      const data = await service.setContinuation(req.params.id, req.body);
      await notify(req, data, "set_continuation", ["continuation"]);
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.use((error, req, res, next) => {
    if (error instanceof multer.MulterError) {
      res.status(400).json({
        error:
          error.code === "LIMIT_FILE_SIZE"
            ? "图片超过上传大小限制"
            : "图片上传失败",
      });
      return;
    }
    next(error);
  });

  return router;
}

module.exports = {
  createQianchuanDataSheetsRouter,
};
