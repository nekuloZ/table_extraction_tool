const express = require("express");

function createLiveComparisonRouter({ service }) {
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

  return router;
}

module.exports = {
  createLiveComparisonRouter,
};
