const express = require("express");

function createLiveMonitorRouter({ service }) {
  const router = express.Router();
  router.get("/status", async (req, res, next) => {
    try {
      res.json({
        data: await service.getStatus({
          roomName: req.query.roomName,
          accountName: req.query.accountName,
        }),
      });
    } catch (error) {
      next(error);
    }
  });
  return router;
}

module.exports = { createLiveMonitorRouter };
