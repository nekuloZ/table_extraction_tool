const express = require("express");

function createQuickRepliesRouter({ service }) {
  const router = express.Router();

  router.get("/", async (req, res, next) => {
    try {
      res.json({ data: await service.listEntries(req.query || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/", async (req, res, next) => {
    try {
      res.status(201).json({ data: await service.createEntry(req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.put("/:id", async (req, res, next) => {
    try {
      res.json({
        data: await service.updateEntry(req.params.id, req.body || {}),
      });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/:id", async (req, res, next) => {
    try {
      res.json({ data: await service.deleteEntry(req.params.id) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/no-match-log", async (req, res, next) => {
    try {
      res.status(201).json({ data: await service.logNoMatch(req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/no-match-log", async (req, res, next) => {
    try {
      const options = {};
      const rawLimit = req.query?.limit;
      if (rawLimit !== undefined && rawLimit !== "") {
        options.limit = Number(rawLimit);
      }
      const rawType = req.query?.type;
      if (rawType !== undefined && rawType !== "") {
        options.type = String(rawType);
      }
      res.json({ data: await service.listNoMatchLogs(options) });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/no-match-log/:id", async (req, res, next) => {
    try {
      res.json({ data: await service.deleteNoMatchLog(req.params.id) });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = {
  createQuickRepliesRouter,
};
