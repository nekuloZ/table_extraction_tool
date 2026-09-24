const { createHash, timingSafeEqual } = require("node:crypto");

const DEVICE_STATUSES = new Set(["pending", "authorized", "revoked"]);

function deviceError(message) {
  const error = new Error(message);
  error.status = 400;
  error.expose = true;
  return error;
}

function normalizeText(value) {
  return String(value || "").trim();
}

function requireText(value, label) {
  const text = normalizeText(value);
  if (!text) throw deviceError(`缺少${label}`);
  return text;
}

function normalizeBrowserSessionDevice(input = {}) {
  const status = normalizeText(input.status) || "pending";
  if (!DEVICE_STATUSES.has(status)) {
    throw deviceError("浏览器会话设备状态不正确");
  }
  return {
    id: requireText(input.id, "设备 ID"),
    label: requireText(input.label, "设备名称"),
    credential: requireText(input.credential, "设备凭据"),
    status,
  };
}

function hashBrowserSessionCredential(credential) {
  return createHash("sha256").update(requireText(credential, "设备凭据")).digest("hex");
}

function browserSessionCredentialMatches(credential, hash) {
  const expected = String(hash || "");
  const actual = hashBrowserSessionCredential(credential);
  if (!expected || expected.length !== actual.length) return false;
  return timingSafeEqual(Buffer.from(actual), Buffer.from(expected));
}

function decideConnectionLease({ existing = null, deviceId, containerId = "", now = new Date(), ttlMs }) {
  const currentDeviceId = requireText(deviceId, "设备 ID");
  const currentContainerId = normalizeText(containerId);
  const duration = Number(ttlMs);
  if (!Number.isFinite(duration) || duration <= 0) {
    throw deviceError("租约时长不正确");
  }
  const expiresAt = new Date(now.getTime() + duration).toISOString();
  if (!existing) return { status: "acquire", expiresAt };

  const activeUntil = new Date(existing.expiresAt || existing.expires_at || "");
  const existingDeviceId = normalizeText(existing.deviceId || existing.device_id);
  const existingContainerId = normalizeText(existing.containerId || existing.container_id);
  if (existingDeviceId === currentDeviceId &&
      (!currentContainerId || existingContainerId === currentContainerId)) {
    return { status: "renew", expiresAt };
  }
  if (Number.isFinite(activeUntil.getTime()) && activeUntil.getTime() > now.getTime()) {
    return { status: "conflict", expiresAt: activeUntil.toISOString() };
  }
  return { status: "acquire", expiresAt };
}

module.exports = {
  DEVICE_STATUSES,
  browserSessionCredentialMatches,
  decideConnectionLease,
  deviceError,
  hashBrowserSessionCredential,
  normalizeBrowserSessionDevice,
};
