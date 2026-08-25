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
        baselineStartDate: req.query.baselineStartDate,
        baselineEndDate: req.query.baselineEndDate,
        roomId: req.query.roomId,
        accountName: req.query.accountName,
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
