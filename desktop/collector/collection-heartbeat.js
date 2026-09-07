// 只同步当前在线事实，不排队补发历史心跳，不读写登录结论或配置 revision。
function createCollectionHeartbeat({ listSessions, request, now = () => new Date(), notify = () => {} }) {
  const states = new Map();
  let pending = null;
  async function send() {
    const sessions = listSessions().filter((s) => s.remoteSessionId && !["retiring", "retired"].includes(s.state));
    const ids = new Set(sessions.map((s) => s.containerId));
    for (const id of states.keys()) if (!ids.has(id)) states.delete(id);
    await Promise.allSettled(sessions.map(async (session) => {
      const previous = states.get(session.containerId);
      if (previous?.nextAt > now().getTime()) return;
      try {
        const reply = await request("/api/competitors/collection/terminal/sessions/heartbeat", {
          body: { deviceId: session.installationId, deviceCredential: session.deviceCredential,
            collectionSessionId: session.remoteSessionId, containerId: session.containerId, protocolVersion: session.protocolVersion },
          signal: AbortSignal.timeout(10_000),
        });
        if (reply?.accepted !== true || Number(reply.collectionSessionId) !== Number(session.remoteSessionId)
          || reply.containerId !== session.containerId || !Number.isFinite(Date.parse(reply.receivedAt))) {
          throw Object.assign(new Error("工作台未确认当前会话心跳"), { code: "HEARTBEAT_ACK_INVALID" });
        }
        states.set(session.containerId, { connected: true, receivedAt: reply.receivedAt, error: "", nextAt: now().getTime() + 30_000 });
      } catch (error) {
        states.set(session.containerId, { connected: false, receivedAt: previous?.receivedAt || null,
          error: error.message || "连接工作台失败", code: error.code || "HEARTBEAT_FAILED", nextAt: now().getTime() + 15_000 });
      }
    }));
    notify();
  }
  return {
    poll() {
      if (!pending) pending = send().finally(() => { pending = null; });
      return pending;
    },
    status(containerId) {
      const value = states.get(containerId);
      return value ? { connected: value.connected, receivedAt: value.receivedAt, error: value.error, code: value.code || null }
        : { connected: false, receivedAt: null, error: "等待工作台确认", code: null };
    },
    reset() { states.clear(); },
  };
}
module.exports = { createCollectionHeartbeat };
