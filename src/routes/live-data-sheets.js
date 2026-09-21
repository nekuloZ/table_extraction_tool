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

function directManualOverrideError() {
  const error = new Error("人工核算请先提交为候选，再显式采用和确认");
  error.status = 400;
  error.code = "SHEET_MANUAL_OVERRIDE_REMOVED";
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

function createLiveDataSheetsRouter({ service, config, collaboration = null, inputAdmission }) {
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

  router.get("/input-submission-targets", async (req, res, next) => {
    try {
      res.json({ data: await service.listPluginInputTargets(req.query.date) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/plugin-targets/resolve", async (req, res, next) => {
    try {
      res.json({ data: await service.resolvePluginTarget(req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/plugin-targets/manual-candidates", async (req, res, next) => {
    try {
      res.json({ data: await service.listPluginTargetManualCandidates(req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/plugin-targets/manual-select", async (req, res, next) => {
    try {
      res.json({ data: await service.selectPluginTargetManually(req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/plugin-targets/smoke", async (req, res, next) => {
    try {
      res.json({ data: await service.recordPluginTargetSmoke(req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/unresolved-inputs", async (req, res, next) => {
    try {
      res.json({ data: await service.listUnresolvedPluginInputs() });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:id/review", async (req, res, next) => {
    try {
      res.json({ data: await service.getReview(req.params.id) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:id/input-evidence", async (req, res, next) => {
    try {
      res.json({ data: await service.listInputEvidence(req.params.id) });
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

  router.post("/input-submissions", async (req, res, next) => {
    try {
      if (!inputAdmission) throw Object.assign(new Error("数据单上传准入未配置"), { status: 503 });
      res.set("Cache-Control", "no-store");
      const admitted = await inputAdmission.admit("live", parseAutoUploadPayload(req.body), req.headers);
      const data = await service.submitPluginInput(admitted.input, { captureContext: admitted.captureContext });
      if (data.accepted && data.sheet) {
        await notify(req, data.sheet, "input_adopted", ["currentVersionId", "status"]);
      } else if (data.pending && data.inputVersion?.sheetId) {
        await notify(req, { id: data.inputVersion.sheetId }, "input_candidate_created", ["inputCandidates"]);
      }
      res.status(data.status || (data.accepted ? 201 : 202)).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/input-submissions/:inputVersionId/assign", async (req, res, next) => {
    try {
      const data = await service.assignUnresolvedInput(
        req.params.inputVersionId,
        req.body || {}
      );
      if (data.inputVersion?.sheetId) {
        await notify(req, { id: data.inputVersion.sheetId }, "input_candidate_assigned", ["inputCandidates"]);
      }
      res.status(data.status || 202).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/input-candidates/:inputVersionId/ignore", async (req, res, next) => {
    try {
      const data = await service.ignoreInputCandidate(
        req.params.inputVersionId,
        req.body || {}
      );
      if (data.inputVersion?.sheetId) {
        await notify(req, { id: data.inputVersion.sheetId }, "input_candidate_ignored", ["inputCandidates"]);
      }
      res.json({ data });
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

  router.post("/:id/confirm", async (req, res, next) => {
    try {
      if (Object.keys(req.body?.manualOverrides || {}).length) {
        throw directManualOverrideError();
      }
      const data = await service.confirm(req.params.id, req.body);
      await notify(req, data, "confirm", ["currentVersionId", "finalMetrics"]);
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
      const data = await service.reset(req.params.id, req.body);
      await notify(req, data, "reset", ["status", "rawMetrics"]);
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/:id/actual-info", async (req, res, next) => {
    try {
      const data = await service.saveActualInfo(req.params.id, req.body);
      await notify(req, data, "save_actual_info", ["context"]);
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

  router.delete('/:id/screenshot-backups/:snapshotId', async (req, res, next) => {
    try {
      const data = await service.deleteScreenshotBackup(req.params.id, req.params.snapshotId);
      await notify(req, { id: Number(req.params.id) }, 'screenshot_backup_deleted', ['screenshots']);
      res.json({ data });
    } catch (error) { next(error); }
  });

  router.get('/:id/screenshot-backups', async (req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store');
      res.json({ data: await service.listScreenshotBackups(req.params.id, {
        requestId: req.query.requestId, beforeId: req.query.beforeId ?? null, limit: req.query.limit ?? 30,
      }) });
    } catch (error) { next(error); }
  });

  router.post('/:id/screenshot-backups', uploadLimiter, upload.single('image'), async (req, res, next) => {
    try {
      const data = await service.saveScreenshotBackup(req.params.id, {
        requestId: req.body?.requestId, file: req.file, sourceIp: req.ip,
      });
      await notify(req, { id: Number(req.params.id) }, 'screenshot_backup_saved', ['screenshots']);
      res.status(201).json({ data });
    } catch (error) { next(error); }
  });

  router.post(
    "/:id/ocr-previews",
    uploadLimiter,
    upload.single("image"),
    async (req, res, next) => {
      try {
        const input = parseAutoUploadPayload(req.body);
        const data = await service.prepareOcrInput(req.params.id, {
          ...input,
          file: req.file,
          sourceIp: req.ip,
        });
        res.status(201).json({ data });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post("/:id/ocr-inputs", async (req, res, next) => {
    try {
      const data = await service.submitOcrInput(req.params.id, req.body || {});
      await notify(req, { id: Number(req.params.id) }, "input_candidate_created", ["inputCandidates"]);
      res.status(data.status || 202).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/:id/manual-inputs", async (req, res, next) => {
    try {
      const data = await service.submitManualInput(req.params.id, req.body || {});
      await notify(req, { id: Number(req.params.id) }, "input_candidate_created", ["inputCandidates"]);
      res.status(data.status || 202).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/:id/input-candidates/:inputVersionId/adopt", async (req, res, next) => {
    try {
      const data = await service.adoptInputCandidate(
        req.params.id,
        req.params.inputVersionId,
        req.body || {}
      );
      if (data.accepted && data.sheet) {
        await notify(req, data.sheet, "input_adopted", ["currentVersionId", "status"]);
      }
      res.status(data.status || 200).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post(
    "/:id/input-candidates/:inputVersionId/reopen-and-adopt",
    async (req, res, next) => {
      try {
        const data = await service.reopenAndAdoptInputCandidate(
          req.params.id,
          req.params.inputVersionId,
          req.body || {}
        );
        if (data.accepted && data.sheet) {
          await notify(req, data.sheet, "input_reopened_and_adopted", [
            "currentVersionId",
            "status",
          ]);
        }
        res.status(data.status || 200).json({ data });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post("/:id/metric-versions/:metricVersionId/restore", async (req, res, next) => {
    try {
      const data = await service.restoreMetricVersion(
        req.params.id,
        req.params.metricVersionId,
        req.body || {}
      );
      if (data.accepted && data.sheet) {
        await notify(req, data.sheet, "metric_version_restored", ["currentVersionId", "status"]);
      }
      res.status(data.status || 200).json({ data });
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
      const data = await service.deleteActualSegment(req.params.id, req.body);
      await notify(req, data, "delete_actual_segment", ["segmentNo"]);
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
