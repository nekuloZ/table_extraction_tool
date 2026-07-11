const express = require("express");

function createCollaborationEventsRouter({ eventHub }) {
  const router = express.Router();

  router.get("/", (req, res) => {
    eventHub.connect(req, res);
  });

  return router;
}

module.exports = {
  createCollaborationEventsRouter,
};
