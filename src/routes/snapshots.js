const express = require("express");
const rateLimit = require("express-rate-limit");
const multer = require("multer");

function uploadError(message) {
  const error = new Error(message);
  error.status = 400;
  error.expose = true;
  return error;
}

function createSnapshotsRouter({ service, config }) {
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

  router.get("/", async (req, res, next) => {
    try {
      res.json({ data: await service.listDay(req.query.date) });
    } catch (error) {
      next(error);
    }
  });

  router.post(
    "/",
    uploadLimiter,
    upload.single("image"),
    async (req, res, next) => {
      try {
        const result = await service.uploadSnapshot({
          file: req.file,
          sourceIp: req.ip,
        });
        res.status(201).json({ data: result });
      } catch (error) {
        next(error);
      }
    }
  );

  router.get("/:id/image-url", async (req, res, next) => {
    try {
      res.json({ data: await service.getImageUrl(req.params.id) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:id/image", async (req, res, next) => {
    try {
      const image = await service.getImage(req.params.id);
      res.set({
        "Content-Type": image.mimeType,
        "Cache-Control": "private, no-store",
      });
      res.send(image.buffer);
    } catch (error) {
      next(error);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      res.json({ data: await service.getSnapshotDetails(req.params.id) });
    } catch (error) {
      next(error);
    }
  });

  router.use((error, req, res, next) => {
    if (error instanceof multer.MulterError) {
      const message =
        error.code === "LIMIT_FILE_SIZE"
          ? "图片超过上传大小限制"
          : "图片上传失败";
      res.status(400).json({ error: message });
      return;
    }
    next(error);
  });

  return router;
}

module.exports = {
  createSnapshotsRouter,
};
