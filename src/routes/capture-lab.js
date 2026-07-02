const express = require("express");
const multer = require("multer");

function uploadError(message) {
  const error = new Error(message);
  error.status = 400;
  error.expose = true;
  return error;
}

function parseRunPayload(req) {
  if (req.body?.payload) {
    try {
      return JSON.parse(req.body.payload);
    } catch {
      throw uploadError("采集实验 payload 格式不正确");
    }
  }
  return req.body || {};
}

function createCaptureLabRouter({ service, config = {} }) {
  const router = express.Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      files: 1,
      fileSize: config.maxUploadBytes || 8 * 1024 * 1024,
    },
    fileFilter(req, file, callback) {
      if (!["image/png", "image/jpeg"].includes(file.mimetype)) {
        callback(uploadError("仅支持 PNG 或 JPEG 图片"));
        return;
      }
      callback(null, true);
    },
  });

  router.get("/runs", async (req, res, next) => {
    try {
      res.json({
        data: await service.listRuns({ limit: req.query.limit }),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/runs", upload.single("image"), async (req, res, next) => {
    try {
      res.status(201).json({
        data: await service.recordRun(parseRunPayload(req), {
          file: req.file,
          sourceIp: req.ip,
        }),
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
  createCaptureLabRouter,
};
