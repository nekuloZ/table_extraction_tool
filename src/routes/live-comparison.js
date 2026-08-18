const express = require("express");

function createLiveComparisonRouter({ chainsService }) {
  const router = express.Router();

  router.get("/chains", async (req, res, next) => {
    try {
      if (!chainsService) {
        return res.status(503).json({ error: "chains 服务未配置" });
      }
      const data = await chainsService.getChains({
        source: req.query.source,
        startDate: req.query.startDate,
        endDate: req.query.endDate,
        roomId: req.query.roomId,
      });
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.get("/streamers/:streamerId/sessions", async (req, res, next) => {
    try {
      if (!chainsService) {
        return res.status(503).json({ error: "chains 服务未配置" });
      }
      const data = await chainsService.getStreamerSessions(req.params.streamerId, {
        source: req.query.source,
        startDate: req.query.startDate,
        endDate: req.query.endDate,
        roomId: req.query.roomId,
      });
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = {
  createLiveComparisonRouter,
};
