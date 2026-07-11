const crypto = require("node:crypto");

function maskIp(value) {
  const ip = String(value || "").trim();
  if (!ip) return "unknown";
  if (ip.includes(":")) return `${ip.split(":").slice(0, 3).join(":")}::*`;
  const parts = ip.split(".");
  return parts.length === 4 ? `${parts.slice(0, 3).join(".")}.*` : "unknown";
}

function createAuditContext(request, secret) {
  const ip = String(request.ip || "").trim();
  const key = String(secret || "").trim();
  const fingerprint = ip && key
    ? crypto.createHmac("sha256", key).update(ip).digest("hex")
    : "";
  return {
    ipFingerprint: fingerprint,
    ipMask: maskIp(ip),
  };
}

module.exports = {
  createAuditContext,
  maskIp,
};
