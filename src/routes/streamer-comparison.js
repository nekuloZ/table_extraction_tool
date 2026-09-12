const express = require("express");

function createStreamerComparisonRouter({ service } = {}) {
  const router = express.Router();

  router.get("/performance", async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    try {
      if (typeof service?.getPerformance !== "function") {
        return res.status(503).json({ error: "streamer performance 服务未配置" });
      }
      const data = await service.getPerformance(req.query);
      res.json({ data });
    } catch (error) { next(error); }
  });

  router.get("/overview", async (req, res, next) => {
    try {
      if (!service) {
        return res.status(503).json({ error: "streamer comparison 服务未配置" });
      }
      const data = await service.getOverview({
        source: req.query.source,
        startDate: req.query.startDate,
        endDate: req.query.endDate,
        roomId: req.query.roomId,
        accountName: req.query.accountName,
        focusStreamerId: req.query.focusStreamerId,
        productId: req.query.productId,
        accountId: req.query.accountId,
        streamerIds: req.query.streamerIds,
        mode: req.query.mode,
      });
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.get("/availability", async (req, res, next) => {
    try {
      if (!service?.getAvailability) {
        return res.status(503).json({ error: "streamer comparison 服务未配置" });
      }
      const data = await service.getAvailability({
        productId: req.query.productId,
        accountId: req.query.accountId,
        source: req.query.source,
        startDate: req.query.startDate,
        endDate: req.query.endDate,
        roomId: req.query.roomId,
        accountName: req.query.accountName,
        mode: req.query.mode,
      });
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = {
  createStreamerComparisonRouter,
};
