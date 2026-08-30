const express = require("express");
function createCompetitorsRouter({ service, collectionRouter }) {
  const router = express.Router();

  if (collectionRouter) {
    router.use("/collection", collectionRouter);
  }

  router.get("/profiles", async (req, res, next) => {
    try {
      res.json({ data: await service.listProfiles(req.query || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/sessions", async (req, res, next) => {
    try {
      res.json({ data: await service.listSessions(req.query || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/import", async (req, res, next) => {
    try {
      res.status(201).json({ data: await service.importPayload(req.body || {}) });
    } catch (error) {
      next(error);
    }
  });

  router.put("/profiles/:uid/tags", async (req, res, next) => {
    try {
      res.json({
        data: await service.updateProfileTags(req.params.uid, req.body || {}),
      });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/profiles/:uid/note", async (req, res, next) => {
    try {
      res.json({
        data: await service.updateProfileNote(req.params.uid, req.body || {}),
      });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/profiles/:uid", async (req, res, next) => {
    try {
      res.json({ data: await service.deleteProfile(req.params.uid) });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/", async (req, res, next) => {
    try {
      res.json({ data: await service.clearAllData() });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = {
  createCompetitorsRouter,
};
