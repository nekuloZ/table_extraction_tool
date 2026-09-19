// Machine-only metadata access. No employee endpoint or anonymous fallback.
(function init(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.PluginSheetAccessClient = api;
})(typeof globalThis === "object" ? globalThis : self, function factory() {
  function create({ resolveBrowserSessionWorkstation, requestJson }) {
    async function send(action, input = {}) {
      const device = await resolveBrowserSessionWorkstation();
      return requestJson("/api/plugin-sheet-access/" + action, {
        method: "POST",
        body: { ...input, deviceId: device.id, deviceCredential: device.credential },
      });
    }
    return {
      async uploadHeaders() {
        const device = await resolveBrowserSessionWorkstation();
        if (!device?.id || !device?.credential) throw new Error("缺少采集设备证明，请重新连接终端");
        return { "x-collector-device-id": device.id, "x-collector-device-credential": device.credential };
      },
      recent: input => send("recent", input),
      schedules: () => send("schedules"),
      sheet: input => send("sheet", input),
      forSchedule: input => send("for-schedule", input),
      operation: input => send("operation", input),
    };
  }
  return { create };
});
