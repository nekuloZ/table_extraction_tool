const express = require("express");
const multer = require("multer");
const { notifyMutation } = require("../collaboration/route-mutation");

function contentDisposition(filename) {
  const asciiFallback = String(filename || "schedule.xlsx").replace(/[^\x20-\x7E]/g, "_");
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

function createSchedulesRouter({ service, controlShiftService = null, collaboration = null, accountProductPeriodService = null }) {
  const router = express.Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { files: 1, fileSize: 5 * 1024 * 1024 },
  });

  async function notify(req, data, resourceType, operation, changedFields = [], resourceId) {
    await notifyMutation({
      collaboration,
      request: req,
      data,
      resourceType,
      operation,
      topics: ["schedule", "live-data", "qianchuan-data", "comparison"],
      changedFields,
      resourceId,
    });
  }
  if (accountProductPeriodService) {
    const products = accountProductPeriodService;
    const respond = (work, status = 200, mutation = null) => async (req, res, next) => {
      try {
        const data = await work(req); // service resolves only after COMMIT (including receipt recovery).
        if (mutation) await notifyMutation({
          collaboration, request: req, data,
          resourceType: mutation.resourceType, operation: mutation.operation,
          resourceId: data?.accountId ?? data?.id ?? req.params.id,
          topics: ["account-products", "schedule", "comparison"],
          changedFields: mutation.changedFields,
        });
        res.status(status).json({ data });
      } catch (error) { next(error); }
    };
    router.get("/operating-products", respond(() => products.listProducts()));
    router.post("/operating-products", respond(req => products.createProduct(req.body), 201, { resourceType: "operating-product", operation: "create", changedFields: ["name"] }));
    router.patch("/operating-products/:id", respond(req => products.renameProduct(req.params.id, req.body), 200, { resourceType: "operating-product", operation: "rename", changedFields: ["name"] }));
    router.get("/accounts/:id/product-periods", respond(req => products.getPeriods(req.params.id)));
    router.post("/accounts/:id/product-periods/preview", respond(req => products.preview(req.params.id, req.body)));
    router.post("/accounts/:id/product-periods/apply", respond(req => products.apply(req.params.id, req.body), 200, { resourceType: "account-product-period", operation: "apply", changedFields: ["periods", "productPeriodRevision"] }));
  }
  router.get("/rooms", async (req, res, next) => {
    try {
      res.json({ data: await service.listRooms() });
    } catch (error) {
      next(error);
    }
  });

  router.put("/rooms/order", async (req, res, next) => {
    try {
      const data = await service.reorderRooms(req.body || {});
      await notify(req, data, "schedule_room", "reorder", ["displayOrder"], "order");
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.put("/rooms/:slot", async (req, res, next) => {
    try {
      const data = await service.renameRoom(req.params.slot, req.body);
      const changedFields = [
        ["name", "name"],
        ["productName", "productName"],
        ["product_name", "productName"],
        ["accountIds", "accountIds"],
        ["account_ids", "accountIds"],
      ]
        .filter(([input]) => Object.prototype.hasOwnProperty.call(req.body || {}, input))
        .map(([, field]) => field);
      await notify(
        req,
        data,
        "schedule_room",
        "update",
        [...new Set(changedFields)],
        req.params.slot
      );
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.get("/accounts", async (req, res, next) => {
    try {
      res.json({ data: await service.listLiveAccounts() });
    } catch (error) {
      next(error);
    }
  });

  router.post("/accounts", async (req, res, next) => {
    try {
      const data = await service.createLiveAccount(req.body || {});
      await notify(req, data, "live_account", "create", ["displayName", "status"], data.id);
      res.status(201).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/accounts/:id/confirm", async (req, res, next) => {
    try {
      const data = await service.confirmLiveAccount(req.params.id);
      await notify(req, data, "live_account", "confirm", ["status"], req.params.id);
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/accounts/:id", async (req, res, next) => {
    try {
      const data = await service.renameLiveAccount(req.params.id, req.body || {});
      await notify(req, data, "live_account", "update", ["displayName"], req.params.id);
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/accounts/:id/merge", async (req, res, next) => {
    try {
      const data = await service.mergeLiveAccount(req.params.id, req.body || {});
      await notify(req, data, "live_account", "merge", ["mergedIntoAccountId"], req.params.id);
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.get("/send-configs", async (req, res, next) => {
    try {
      res.json({ data: await service.listSendConfigs() });
    } catch (error) {
      next(error);
    }
  });

  router.post("/send-configs", async (req, res, next) => {
    try {
      const data = await service.createSendConfig(req.body || {});
      await notify(req, data, "schedule_send_config", "create", ["name", "rooms", "enabled"], data.id);
      res.status(201).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.put("/send-configs/:id", async (req, res, next) => {
    try {
      const data = await service.updateSendConfig(req.params.id, req.body || {});
      await notify(req, data, "schedule_send_config", "update", ["name", "rooms", "enabled"], req.params.id);
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.get("/streamers", async (req, res, next) => {
    try {
      res.json({ data: await service.listStreamers() });
    } catch (error) {
      next(error);
    }
  });

  router.get("/operators", async (req, res, next) => {
    try {
      res.json({ data: await service.listOperators() });
    } catch (error) {
      next(error);
    }
  });

  router.get("/streamers/identity-issues", async (req, res, next) => {
    try {
      res.json({ data: await service.listStreamerIdentityIssues() });
    } catch (error) {
      next(error);
    }
  });

  router.get("/readiness", async (req, res, next) => {
    try {
      res.json({
        data: await service.listReadiness({
          roomId: req.query.roomId,
          date: req.query.date,
          from: req.query.from,
          to: req.query.to,
        }),
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/control-shifts", async (req, res, next) => {
    try {
      if (!controlShiftService) {
        const error = new Error("中控排班服务未启用");
        error.status = 503;
        error.expose = true;
        throw error;
      }
      res.json({
        data: await controlShiftService.listRange(req.query.start, req.query.end),
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/control-shifts/:date/latest", async (req, res, next) => {
    try {
      if (!controlShiftService) {
        const error = new Error("中控排班服务未启用");
        error.status = 503;
        error.expose = true;
        throw error;
      }
      res.json({ data: await controlShiftService.getLatest(req.params.date) });
    } catch (error) {
      next(error);
    }
  });

  router.put("/control-shifts/:date", async (req, res, next) => {
    try {
      if (!controlShiftService) {
        const error = new Error("中控排班服务未启用");
        error.status = 503;
        error.expose = true;
        throw error;
      }
      const data = await controlShiftService.saveOverride(req.params.date, req.body);
      await notify(
        req,
        data,
        "control_shift",
        "override",
        ["shift", "isManual"],
        req.params.date
      );
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/control-shifts/:date", async (req, res, next) => {
    try {
      if (!controlShiftService) {
        const error = new Error("中控排班服务未启用");
        error.status = 503;
        error.expose = true;
        throw error;
      }
      const data = await controlShiftService.resetOverride(req.params.date);
      await notify(
        req,
        data,
        "control_shift",
        "reset_override",
        ["shift", "isManual"],
        req.params.date
      );
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/streamers", async (req, res, next) => {
    try {
      const data = await service.createStreamer(req.body, {employee:req.employee});
      if (!data.operation.replayed) {
        await notify(req, data, "schedule_streamer", "create", ["streamer", "periods"], data.streamer.id);
      }
      res.status(201).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.put("/streamers/:id", async (req, res, next) => {
    try {
      const data = await service.updateStreamer(req.params.id, req.body);
      await notify(req, data, "schedule_streamer", "update", ["streamer"]);
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/streamers/:id", async (req, res, next) => {
    try {
      const data = await service.removeStreamer(req.params.id, req.body);
      await notify(req, data, "schedule_streamer", "remove", ["streamer"]);
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.get("/week", async (req, res, next) => {
    try {
      res.json({
        data: await service.listWeek(req.query.start, {
          roomId: req.query.roomId,
          roomName: req.query.room,
        }),
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/", async (req, res, next) => {
    try {
      res.json({ data: await service.listDay(req.query.date) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/export", async (req, res, next) => {
    try {
      const result = await service.exportExcel(req.query);
      res.set({
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": contentDisposition(result.filename),
        "Cache-Control": "no-store",
      });
      res.send(result.buffer);
    } catch (error) {
      next(error);
    }
  });

  router.post("/preview-text", async (req, res, next) => {
    try {
      res.json({ data: await service.previewText(req.body.text) });
    } catch (error) {
      next(error);
    }
  });

  router.post(
    "/preview-file",
    upload.single("file"),
    async (req, res, next) => {
      try {
        res.json({ data: await service.previewFile(req.file) });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post("/import", async (req, res, next) => {
    try {
      const data = await service.importGroups(req.body.groups);
      await notify(req, data, "schedule_batch", "import", ["entries"], req.body?.groups?.[0]?.scheduleDate || "import");
      res.status(201).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/copy-day", async (req, res, next) => {
    try {
      const data = await service.copyDay(req.body);
      await notify(req, data, "schedule_batch", "copy_day", ["entries"], data.targetDate);
      res.status(201).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/copy-week", async (req, res, next) => {
    try {
      const data = await service.copyWeek(req.body);
      await notify(req, data, "schedule_batch", "copy_week", ["entries"], data.targetStart);
      res.status(201).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/operations", async (req, res, next) => {
    try {
      const data = await service.applyOperations(req.body || {});
      await notify(req, data, "schedule_batch", "apply_operations", ["entries"], "batch");
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.get("/range", async (req, res, next) => {
    try {
      res.json({
        data: await service.listRange(
          req.query.start,
          req.query.end,
          {
            roomId: req.query.roomId,
            roomName: req.query.room,
          }
        ),
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/streamers/:id", async (req, res, next) => {
    try {
      res.json({data:await service.getStreamerLifecycleDetail(req.params.id)});
    } catch (error) {
      next(error);
    }
  });

  router.get("/streamers/:id/archive-preview", async (req, res, next) => {
    try {
      res.json({ data: await service.previewArchiveStreamer(req.params.id, req.query) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/streamers/:id/lifecycle", async (req, res, next) => {
    try {
      const data = await service.transitionStreamerLifecycle(req.params.id, req.body, {employee:req.employee});
      // A replay is a receipt, not a fresh mutation of the current profile.
      if (!data.operation.replayed) {
        await notify(req, data, "schedule_streamer", "lifecycle", ["streamer", "periods"], req.params.id);
      }
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.get("/streamers/:id/workload", async (req, res, next) => {
    try {
      res.json({ data: await service.getStreamerWorkload(req.params.id, req.query) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/streamers/:id/archive", async (req, res, next) => {
    try {
      const data = await service.archiveStreamer(req.params.id, req.body, {employee:req.employee});
      if (!data.operation.replayed) {
        await notify(req, data, "schedule_streamer", "archive", ["streamer", "periods"], req.params.id);
      }
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/streamers/:id/restore", async (req, res, next) => {
    try {
      const data = await service.restoreStreamer(req.params.id, req.body, {employee:req.employee});
      if (!data.operation.replayed) {
        await notify(req, data, "schedule_streamer", "restore", ["streamer", "periods"], req.params.id);
      }
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.get("/projections", async (req, res, next) => {
    try {
      res.json({
        data: await service.listProjectionStatus({
          start: req.query.start,
          end: req.query.end,
          date: req.query.date,
        }),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/projections/:date/:projectionType/retry", async (req, res, next) => {
    try {
      const data = await service.retryProjection({
        date: req.params.date,
        projectionType: req.params.projectionType,
        generation: req.body?.generation,
      });
      await notify(
        req,
        data,
        "schedule_projection",
        "retry",
        ["status", "generation"],
        `${req.params.date}:${req.params.projectionType}`
      );
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/", async (req, res, next) => {
    try {
      const data = await service.create(req.body);
      await notify(req, data, "schedule_entry", "create", ["entry"]);
      res.status(201).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.put("/:id", async (req, res, next) => {
    try {
      const data = await service.update(req.params.id, req.body);
      await notify(req, data, "schedule_entry", "update", ["entry"]);
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.post("/:id/cancel", async (req, res, next) => {
    try {
      const data = await service.cancel(req.params.id, req.body || {});
      await notify(
        req,
        data,
        "schedule_entry",
        "cancel",
        ["status", "cancellationReason", "data_sheets"],
        req.params.id
      );
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/:id/correction", async (req, res, next) => {
    try {
      const data = await service.correct(req.params.id, req.body);
      await notify(
        req,
        data,
        "schedule_entry",
        "correction",
        ["planned_entry", "reason"],
        req.params.id
      );
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:id/corrections", async (req, res, next) => {
    try {
      res.json({ data: await service.listCorrections(req.params.id) });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/:id", async (req, res, next) => {
    try {
      const data = await service.remove(req.params.id, req.body || {});
      await notify(req, data, "schedule_entry", "remove", ["entry"]);
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.use((error, req, res, next) => {
    if (error instanceof multer.MulterError) {
      res.status(400).json({
        error:
          error.code === "LIMIT_FILE_SIZE"
            ? "排班文件不能超过 5 MB"
            : "排班文件上传失败",
      });
      return;
    }
    next(error);
  });

  return router;
}

module.exports = {
  createSchedulesRouter,
};
