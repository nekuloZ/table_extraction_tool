const express = require("express");
const multer = require("multer");

function contentDisposition(filename) {
  const asciiFallback = String(filename || "schedule.xlsx").replace(/[^\x20-\x7E]/g, "_");
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

function createSchedulesRouter({ service }) {
  const router = express.Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { files: 1, fileSize: 5 * 1024 * 1024 },
  });

  router.get("/rooms", async (req, res, next) => {
    try {
      res.json({ data: await service.listRooms() });
    } catch (error) {
      next(error);
    }
  });

  router.put("/rooms/:slot", async (req, res, next) => {
    try {
      res.json({
        data: await service.renameRoom(req.params.slot, req.body),
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/streamers", async (req, res, next) => {
    try {
      res.json({ data: await service.listStreamers() });
    } catch (error) {
      next(error);
    }
  });

  router.get("/operators", async (req, res, next) => {
    try {
      res.json({ data: await service.listOperators() });
    } catch (error) {
      next(error);
    }
  });

  router.post("/streamers", async (req, res, next) => {
    try {
      res.status(201).json({
        data: await service.createStreamer(req.body),
      });
    } catch (error) {
      next(error);
    }
  });

  router.put("/streamers/:id", async (req, res, next) => {
    try {
      res.json({
        data: await service.updateStreamer(req.params.id, req.body),
      });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/streamers/:id", async (req, res, next) => {
    try {
      res.json({
        data: await service.removeStreamer(req.params.id),
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/week", async (req, res, next) => {
    try {
      res.json({
        data: await service.listWeek(req.query.start, req.query.room),
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/", async (req, res, next) => {
    try {
      res.json({ data: await service.listDay(req.query.date) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/export", async (req, res, next) => {
    try {
      const result = await service.exportExcel(req.query);
      res.set({
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": contentDisposition(result.filename),
        "Cache-Control": "no-store",
      });
      res.send(result.buffer);
    } catch (error) {
      next(error);
    }
  });

  router.post("/preview-text", async (req, res, next) => {
    try {
      res.json({ data: await service.previewText(req.body.text) });
    } catch (error) {
      next(error);
    }
  });

  router.post(
    "/preview-file",
    upload.single("file"),
    async (req, res, next) => {
      try {
        res.json({ data: await service.previewFile(req.file) });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post("/import", async (req, res, next) => {
    try {
      res.status(201).json({
        data: await service.importGroups(req.body.groups),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/copy-day", async (req, res, next) => {
    try {
      res.status(201).json({
        data: await service.copyDay(req.body),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/copy-week", async (req, res, next) => {
    try {
      res.status(201).json({
        data: await service.copyWeek(req.body),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/share-day", async (req, res, next) => {
    try {
      res.json({
        data: await service.shareDay(req.body),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/", async (req, res, next) => {
    try {
      res.status(201).json({ data: await service.create(req.body) });
    } catch (error) {
      next(error);
    }
  });

  router.put("/:id", async (req, res, next) => {
    try {
      res.json({ data: await service.update(req.params.id, req.body) });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/:id", async (req, res, next) => {
    try {
      res.json({ data: await service.remove(req.params.id) });
    } catch (error) {
      next(error);
    }
  });

  router.use((error, req, res, next) => {
    if (error instanceof multer.MulterError) {
      res.status(400).json({
        error:
          error.code === "LIMIT_FILE_SIZE"
            ? "排班文件不能超过 5 MB"
            : "排班文件上传失败",
      });
      return;
    }
    next(error);
  });

  return router;
}

module.exports = {
  createSchedulesRouter,
};
