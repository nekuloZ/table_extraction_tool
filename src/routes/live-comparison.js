const express = require("express");

function createLiveComparisonRouter({ service, interpretService, liveDataSheetService }) {
  const router = express.Router();

  router.post("/share", async (req, res, next) => {
    try {
      const { template, params, target } = req.body || {};
      if (!template) {
        return res.status(400).json({ error: "缺少 template" });
      }
      if (!params || typeof params !== "object") {
        return res.status(400).json({ error: "缺少 params" });
      }
      const data = await service.share({ template, params, target });
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/interpret", async (req, res, next) => {
    try {
      const { template, params, audience, options } = req.body || {};
      if (!interpretService) {
        return res.status(503).json({ error: "interpret 服务未配置" });
      }
      const data = await interpretService.interpret({
        template,
        params,
        audience,
        options,
      });
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.get("/hosts/:hostName/sessions", async (req, res, next) => {
    try {
      if (!liveDataSheetService) {
        return res.status(503).json({ error: "直播数据单服务未配置" });
      }
      const data = await liveDataSheetService.listByHostName(
        req.params.hostName,
        {
          startDate: req.query.startDate,
          endDate: req.query.endDate,
        }
      );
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
