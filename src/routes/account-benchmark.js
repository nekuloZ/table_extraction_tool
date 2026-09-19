const express = require("express");
function createAccountBenchmarkRouter({ service }) {
  const router = express.Router();
  for (const [path, method, allowed] of [
    ["/options", "getOptions", ["productId", "startDate", "endDate"]],
    ["/overview", "getOverview", ["productId", "ownAccountId", "ownAccountIds", "viewMode", "baselineAccountId", "competitorTargetIds", "startDate", "endDate"]],
  ]) {
    router.get(path, async (req, res, next) => {
      try {
        if (Object.entries(req.query).some(([key, value]) => !allowed.includes(key) || typeof value !== "string")) {
          throw Object.assign(new Error("查询参数无效或重复"), { status: 400, code: "INVALID_SCOPE", expose: true });
        }
        res.set("Cache-Control", "no-store");
        res.json({ data: await service[method](req.query) });
      } catch (error) { next(error); }
    });
  }
  return router;
}
module.exports = { createAccountBenchmarkRouter };
