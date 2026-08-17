const express = require("express");

function createSheetPendingMessagesRouter({ service }) {
  const router = express.Router();

  router.get("/", async (req, res, next) => {
    try {
      res.json({ data: await service.list({ limit: req.query.limit }) });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = {
  createSheetPendingMessagesRouter,
};
