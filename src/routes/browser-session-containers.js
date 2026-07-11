const express = require("express");

function createBrowserSessionContainersRouter({ service }) {
  const router = express.Router();

  router.post("/register", async (req, res, next) => {
    try {
      const data = await service.registerInstallation(req.body || {});
      res.status(201).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/connections", async (req, res, next) => {
    try {
      const data = await service.claimConnection(req.body || {});
      res.status(201).json({ data });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = {
  createBrowserSessionContainersRouter,
};
