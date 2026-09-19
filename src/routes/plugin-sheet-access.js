const express = require('express');
function createPluginSheetAccessRouter({ service }) {
  const router = express.Router();
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  for (const [path, method] of [['recent','recent'], ['schedules','schedules'],
    ['sheet','sheet'], ['for-schedule','forSchedule'], ['operation','operation']]) {
    router.post('/' + path, async (req, res, next) => {
      try { res.json({ data: await service[method](req.body || {}) }); } catch (error) { next(error); }
    });
  }
  return router;
}
module.exports = { createPluginSheetAccessRouter };
