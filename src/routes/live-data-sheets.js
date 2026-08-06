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

function createLiveDataSheetsRouter({ service, autoUploadService, config, collaboration = null }) {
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
      resourceType: "live_data_sheet",
      operation,
      topics: ["live-data", "qianchuan-data", "comparison"],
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

  router.get("/export", async (req, res, next) => {
    try {
      const result = await service.exportActual(req.query);
      res
        .status(200)
        .set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
        .set("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(result.filename)}`)
        .send(result.buffer);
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
          const error = new Error("直播数据单自动上传服务未启用");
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
      const isDashboardImport = req.body?.source === "compass_dashboard";
      const data = isDashboardImport
        ? await service.importDashboardMetrics(req.params.id, {
            metrics: req.body.metrics,
            productName: req.body.productName,
            captureContext: req.body.captureContext,
            submissionKey: req.body.submissionKey,
            ...(req.body.forceOverwrite === true ? { forceOverwrite: true } : {}),
          })
        : await service.importMetrics(req.params.id, {
            metrics: req.body.metrics,
            productName: req.body.productName,
            captureContext: req.body.captureContext,
          });
      const sheet = isDashboardImport ? data.sheet : data;
      await notify(req, sheet, "import_metrics", ["rawMetrics"]);
      res.status(data.pending ? 202 : isDashboardImport && data.idempotent ? 200 : 201).json({ data });
    } catch (error) {
      next(error);
    }
  });
  router.post("/:id/confirm", async (req, res, next) => {
    try {
      const data = await service.confirm(req.params.id, req.body);
      await notify(req, data, "confirm", ["manualOverrides", "finalMetrics"]);
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/:id/not-started", async (req, res, next) => {
    try {
      const data = await service.markNotStarted(req.params.id, req.body);
      await notify(req, data, "mark_not_started", ["status"]);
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

  router.patch("/:id/actual-info", async (req, res, next) => {
    try {
      const data = await service.saveActualInfo(req.params.id, req.body);
      await notify(req, data, "save_actual_info", ["context", "continuation"]);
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

  router.post("/:id/actual-segments", async (req, res, next) => {
    try {
      const data = await service.createActualSegment(req.params.id, req.body);
      await notify(req, data, "create_actual_segment", ["segmentNo", "context"]);
      res.status(201).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/:id/actual-segment", async (req, res, next) => {
    try {
      const data = await service.deleteActualSegment(req.params.id);
      await notify(req, data, "delete_actual_segment", ["segmentNo"]);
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
  createLiveDataSheetsRouter,
};
