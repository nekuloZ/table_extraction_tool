const express = require("express");
const { randomUUID } = require("node:crypto");
const { fingerprint } = require("../services/schedule-sheet-sync-operator");
const EXPECTED_ERRORS = new Set(["SYNC_SCHEDULE_MISSING", "SYNC_TARGET_UNRESOLVED", "SYNC_PRODUCT_UNRESOLVED", "SYNC_ACCOUNT_MISMATCH", "SYNC_TEXT_REQUIRED", "SYNC_ID_INVALID", "SYNC_DATE_INVALID", "SYNC_TIME_INVALID", "SYNC_REGION_INVALID", "SYNC_REVISION_INVALID", "PRODUCT_PERIOD_OVERLAP"]);
function createScheduleSheetSyncRouter({ service, operator, writesEnabled = false }) {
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
        try {
          const preview = await service.preview(scheduleId);
          items.push({ scheduleId, ...preview, fingerprint: fingerprint(preview.draft), operationId: randomUUID() });
        }
        catch (error) {
          if (!EXPECTED_ERRORS.has(error.code)) throw error;
          items.push({ scheduleId, eligibility: "blocked", reason: error.code });
        }
      }
      res.set("Cache-Control", "no-store").json({ data: { previewOnly: true, writesEnabled: writesEnabled && Boolean(operator), items } });
    } catch (error) { next(error); }
  });
  router.post("/execute", async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!writesEnabled || !operator) return res.status(403).json({ error: "服务器尚未开放同步写入", code: "SYNC_WRITES_DISABLED" });
    // Reject cross-site browser requests; this is not a substitute for deployment access controls.
    const origin = req.get("Origin");
    let sameOrigin = false;
    try { sameOrigin = Boolean(origin) && new URL(origin).host === req.get("Host"); } catch {}
    if (!sameOrigin || req.get("X-Schedule-Sync-Confirm") !== "1") return res.status(403).json({ error: "请从工作台确认同步", code: "SYNC_ORIGIN_REJECTED" });
    const body = req.body || {};
    if (Object.keys(body).some(k => !["scheduleId", "operationId", "expectedHash", "confirm"].includes(k)) || body.confirm !== true)
      return res.status(400).json({ error: "请确认预览内容后同步", code: "SYNC_CONFIRMATION_REQUIRED" });
    try {
      const data = await operator.run({ ...body, mode: "execute" });
      return res.json({ data });
    } catch (error) {
      const code = /^(SYNC|LARK_SHEETS)_[A-Z0-9_]+$/.test(error.code || "") ? error.code : "SYNC_EXECUTE_FAILED";
      return res.status(409).json({ error: "同步未确认成功，请重新检查状态；不要重复提交", code });
    }
  });
  return router;
}
module.exports = { createScheduleSheetSyncRouter };
