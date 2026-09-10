const express = require("express");
const EXPECTED_ERRORS = new Set(["SYNC_SCHEDULE_MISSING", "SYNC_TARGET_UNRESOLVED", "SYNC_PRODUCT_UNRESOLVED", "SYNC_ACCOUNT_MISMATCH", "SYNC_TEXT_REQUIRED", "SYNC_ID_INVALID", "SYNC_DATE_INVALID", "SYNC_TIME_INVALID", "SYNC_REGION_INVALID", "SYNC_REVISION_INVALID", "PRODUCT_PERIOD_OVERLAP"]);
function createScheduleSheetSyncRouter({ service }) {
  const router = express.Router();
  // Read-only despite POST (bounded list input). Never expose reserve/activate/outcome here.
  router.post("/preview", async (req, res, next) => {
    try {
      const ids = req.body?.scheduleIds;
      if (!Array.isArray(ids) || ids.length > 200 || ids.some(id => !Number.isSafeInteger(id) || id <= 0)) {
        return res.status(400).json({ error: "请提交最多 200 个有效排班 ID", code: "SYNC_IDS_INVALID" });
      }
      const items = [];
      for (const scheduleId of new Set(ids)) {
        try { items.push({ scheduleId, ...await service.preview(scheduleId) }); }
        catch (error) {
          if (!EXPECTED_ERRORS.has(error.code)) throw error;
          items.push({ scheduleId, eligibility: "blocked", reason: error.code });
        }
      }
      res.set("Cache-Control", "no-store").json({ data: { previewOnly: true, items } });
    } catch (error) { next(error); }
  });
  return router;
}
module.exports = { createScheduleSheetSyncRouter };
