// 最小内部写权限边界（目标架构 §5.3）：Web 写操作要求 X-Internal-Token。
// 设备端点（领取/回传/会话登记/验证/退役）与扩展导入豁免——它们走设备凭据或本机执行凭据。
// maintenance（证据清理等破坏性运维操作）不豁免：本身无设备凭据，必须持写令牌。
// 读操作本阶段不强制（最小边界）。
const DEVICE_WRITE_EXEMPTIONS = [
  /^\/collection\/runs\/claim$/,
  /^\/collection\/runs\/\d+\/(complete|fail|progress)$/,
  /^\/collection\/sessions$/,
  /^\/collection\/sessions\/\d+\/(retire|validation)$/,
  /^\/import$/,
];

function isMutating(method) {
  return !["GET", "HEAD", "OPTIONS"].includes(String(method || "").toUpperCase());
}

function createInternalWriteTokenGuard({ token = "" } = {}) {
  const expected = String(token || "").trim();
  return function internalWriteTokenGuard(req, res, next) {
    if (!expected) return next();
    if (!isMutating(req.method)) return next();
    const path = String(req.path || "");
    if (DEVICE_WRITE_EXEMPTIONS.some((pattern) => pattern.test(path))) return next();
    const provided = String(req.get("x-internal-token") || "").trim();
    if (provided && provided === expected) return next();
    res.status(401).json({
      error: "写操作需要内部令牌（X-Internal-Token）",
      errorCode: "internal_write_token_required",
    });
  };
}

module.exports = {
  createInternalWriteTokenGuard,
};
