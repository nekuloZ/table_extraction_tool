const express = require("express");
const { notifyMutation } = require("../collaboration/route-mutation");

function createQianchuanPlansRouter({ service, collaboration = null }) {
  const router = express.Router();

  async function notify(req, data, operation) {
    await notifyMutation({
      collaboration,
      request: req,
      data,
      resourceType: "qianchuan_plan",
      resourceId: data.id,
      operation,
      topics: ["qianchuan-plans"],
      changedFields: ["plans"],
    });
  }

  router.get("/", async (req, res, next) => {
    try {
      res.json({ data: await service.listPlans() });
    } catch (error) {
      next(error);
    }
  });

  router.post("/", async (req, res, next) => {
    try {
      const data = await service.createPlan(req.body || {});
      await notify(req, data, "create");
      res.status(201).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/:id", async (req, res, next) => {
    try {
      const data = await service.updatePlan(req.params.id, req.body || {});
      await notify(req, data, "update");
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/:id", async (req, res, next) => {
    try {
      const data = await service.deletePlan(req.params.id);
      await notify(req, data, "delete");
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = {
  createQianchuanPlansRouter,
};
