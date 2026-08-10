// 截图文件维护：登记下载、保留每个采集范围的最新文件，并按日清理过期记录。
(function initCaptureImageMaintenanceController(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.CaptureImageMaintenanceController = api;
})(typeof globalThis === "object" ? globalThis : self, function createCaptureImageMaintenanceControllerApi() {
  function create(dependencies = {}) {
    const {
      alarmApi,
      captureDownloadRegistryKey,
      chrome,
      defaultImageCleanupTime = "03:30",
      defaultImageRetentionDays = 7,
      imageCleanupAlarmName,
      imageCleanupSettingsKey,
      imageRetentionOptions = new Set([3, 7, 30]),
    } = dependencies;

    function normalizeImageCleanupSettings(input = {}) {
      const retentionDays = Number(input.retentionDays);
      return {
        enabled: input.enabled !== false,
        retentionDays: imageRetentionOptions.has(retentionDays)
          ? retentionDays
          : defaultImageRetentionDays,
        cleanupTime: defaultImageCleanupTime,
        lastRunAt: String(input.lastRunAt || ""),
        lastResult: input.lastResult || null,
      };
    }

    async function getImageCleanupSettings() {
      const result = await chrome.storage.local.get([imageCleanupSettingsKey]);
      return normalizeImageCleanupSettings(result[imageCleanupSettingsKey] || {});
    }

    async function saveImageCleanupSettings(input = {}) {
      const settings = normalizeImageCleanupSettings(input);
      await chrome.storage.local.set({ [imageCleanupSettingsKey]: settings });
      return settings;
    }

    async function getCaptureDownloadRegistry() {
      const result = await chrome.storage.local.get([captureDownloadRegistryKey]);
      return Array.isArray(result[captureDownloadRegistryKey]) ? result[captureDownloadRegistryKey] : [];
    }

    async function rememberCaptureDownload(record = {}) {
      if (!Number.isInteger(Number(record.downloadId))) return;
      const registry = await getCaptureDownloadRegistry();
      const next = [
        {
          downloadId: Number(record.downloadId),
          filename: String(record.filename || ""),
          capturedAt: String(record.capturedAt || new Date().toISOString()),
          profileId: String(record.profileId || ""),
          executorInstanceId: String(record.executorInstanceId || ""),
          roomName: String(record.roomName || ""),
          accountName: String(record.accountName || ""),
        },
        ...registry.filter((item) => Number(item.downloadId) !== Number(record.downloadId)),
      ].slice(0, 2000);
      await chrome.storage.local.set({ [captureDownloadRegistryKey]: next });
    }

    function removeDownloadedFile(downloadId) {
      return new Promise((resolve, reject) => {
        if (!chrome.downloads?.removeFile) {
          reject(new Error("当前插件没有 downloads.removeFile 权限"));
          return;
        }
        chrome.downloads.removeFile(Number(downloadId), () => {
          const lastError = chrome.runtime.lastError;
          if (lastError) {
            reject(new Error(lastError.message));
            return;
          }
          resolve(true);
        });
      });
    }

    function imageCleanupKey(record = {}) {
      return [record.executorInstanceId, record.profileId, record.roomName, record.accountName]
        .map((value) => String(value || "").trim())
        .join("|") || "unscoped";
    }

    async function runImageCleanup({ force = false } = {}) {
      const settings = await getImageCleanupSettings();
      if (!force && !settings.enabled) return { skipped: true, settings };
      const now = Date.now();
      const cutoffMs = now - settings.retentionDays * 24 * 60 * 60 * 1000;
      const registry = await getCaptureDownloadRegistry();
      const sorted = [...registry].sort(
        (left, right) => new Date(right.capturedAt || 0).getTime() - new Date(left.capturedAt || 0).getTime()
      );
      const retainedKeys = new Set();
      const nextRegistry = [];
      let removed = 0;
      let failed = 0;
      let kept = 0;
      for (const item of sorted) {
        const capturedAtMs = new Date(item.capturedAt || 0).getTime();
        const stale = Number.isFinite(capturedAtMs) && capturedAtMs < cutoffMs;
        const key = imageCleanupKey(item);
        const keepLatest = !retainedKeys.has(key);
        if (!stale || keepLatest) {
          nextRegistry.push(item);
          retainedKeys.add(key);
          kept += 1;
          continue;
        }
        try {
          await removeDownloadedFile(item.downloadId);
          removed += 1;
        } catch (error) {
          failed += 1;
          nextRegistry.push({ ...item, cleanupError: error.message || "清理失败" });
        }
      }
      const finishedAt = new Date().toISOString();
      const result = {
        scanned: registry.length,
        removed,
        failed,
        kept,
        cutoffAt: new Date(cutoffMs).toISOString(),
        finishedAt,
      };
      await chrome.storage.local.set({ [captureDownloadRegistryKey]: nextRegistry });
      const nextSettings = await saveImageCleanupSettings({
        ...settings,
        lastRunAt: finishedAt,
        lastResult: result,
      });
      return { ...result, settings: nextSettings };
    }

    async function getImageCleanupStatus() {
      const settings = await getImageCleanupSettings();
      const registry = await getCaptureDownloadRegistry();
      return { ...settings, registeredCount: registry.length };
    }

    function nextImageCleanupAt(nowMs = Date.now()) {
      const [hours, minutes] = String(defaultImageCleanupTime).split(":").map(Number);
      const next = new Date(nowMs);
      next.setHours(Number.isInteger(hours) ? hours : 3, Number.isInteger(minutes) ? minutes : 30, 0, 0);
      if (next.getTime() <= nowMs) next.setDate(next.getDate() + 1);
      return next.getTime();
    }

    async function restoreImageCleanupAlarm() {
      const alarms = alarmApi();
      if (!alarms?.create || !alarms?.get) return null;
      const existing = await new Promise((resolve) => alarms.get(imageCleanupAlarmName, (alarm) => resolve(alarm || null)));
      if (!existing) {
        alarms.create(imageCleanupAlarmName, { when: nextImageCleanupAt(), periodInMinutes: 24 * 60 });
      }
      return getImageCleanupStatus();
    }

    return {
      getCaptureDownloadRegistry,
      getImageCleanupSettings,
      getImageCleanupStatus,
      rememberCaptureDownload,
      restoreImageCleanupAlarm,
      runImageCleanup,
      saveImageCleanupSettings,
    };
  }

  return { create };
});
