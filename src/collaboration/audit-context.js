const crypto = require("node:crypto");

function maskIp(value) {
  const ip = String(value || "").trim();
  if (!ip) return "unknown";
  if (ip.includes(":")) return `${ip.split(":").slice(0, 3).join(":")}::*`;
  const parts = ip.split(".");
  return parts.length === 4 ? `${parts.slice(0, 3).join(".")}.*` : "unknown";
}

function createAuditContext(request, secret) {
  // employee is installed by the server access middleware, never taken from
  // headers/body. Keep the admitted identity even if a long write finishes later.
  const employee = request.employee;
  const hasEmployee = typeof employee?.id === "string" && /^[1-9]\d{0,18}$/.test(employee.id) &&
    BigInt(employee.id) <= 9223372036854775807n && typeof employee.name === "string";
  const ip = String(request.ip || "").trim();
  const key = String(secret || "").trim();
  const fingerprint = ip && key
    ? crypto.createHmac("sha256", key).update(ip).digest("hex")
    : "";
  return {
    ipFingerprint: fingerprint,
    ipMask: maskIp(ip),
    employeeUserId: hasEmployee ? employee.id : null,
    employeeName: hasEmployee ? employee.name.slice(0, 200) : null,
  };
}

module.exports = {
  createAuditContext,
  maskIp,
};
