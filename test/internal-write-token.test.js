const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createInternalWriteTokenGuard,
} = require("../src/routes/middleware/internal-write-token");

function runGuard(guard, { method = "GET", path = "/", token = "" } = {}) {
  const req = {
    method,
    path,
    get: (name) => (name.toLowerCase() === "x-internal-token" ? token : undefined),
  };
  let statusCode = null;
  let body = null;
  let passed = false;
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      body = payload;
      return this;
    },
  };
  guard(req, res, () => {
    passed = true;
  });
  return { passed, statusCode, body };
}

test("读操作与设备端点放行，Web 写操作要求内部令牌", () => {
  const guard = createInternalWriteTokenGuard({ token: "secret-1" });

  // 读操作不强制
  assert.equal(runGuard(guard, { method: "GET", path: "/collection/targets" }).passed, true);

  // 设备端点豁免（走设备凭据）
  assert.equal(runGuard(guard, { method: "POST", path: "/collection/runs/claim" }).passed, true);
  assert.equal(runGuard(guard, { method: "POST", path: "/collection/runs/12/complete" }).passed, true);
  assert.equal(runGuard(guard, { method: "POST", path: "/collection/sessions" }).passed, true);
  assert.equal(runGuard(guard, { method: "POST", path: "/collection/sessions/3/validation" }).passed, true);
  assert.equal(runGuard(guard, { method: "POST", path: "/import" }).passed, true);

  // Web 写操作：无 token → 401
  const denied = runGuard(guard, { method: "POST", path: "/collection/targets" });
  assert.equal(denied.passed, false);
  assert.equal(denied.statusCode, 401);
  assert.equal(denied.body.errorCode, "internal_write_token_required");

  // 错误 token → 401
  assert.equal(
    runGuard(guard, { method: "DELETE", path: "/collection/targets/2", token: "wrong" }).passed,
    false
  );

  // 正确 token → 放行
  assert.equal(
    runGuard(guard, { method: "POST", path: "/collection/targets", token: "secret-1" }).passed,
    true
  );
  assert.equal(
    runGuard(guard, { method: "PATCH", path: "/collection/sessions/3", token: "secret-1" }).passed,
    true
  );
});

test("maintenance 破坏性运维端点不豁免，必须持写令牌", () => {
  const guard = createInternalWriteTokenGuard({ token: "secret-1" });

  // 无 token → 401（该端点本身无设备凭据，公网可调即洞）
  const denied = runGuard(guard, { method: "POST", path: "/collection/maintenance/evidence-retention" });
  assert.equal(denied.passed, false);
  assert.equal(denied.statusCode, 401);

  // 带 token → 放行
  assert.equal(
    runGuard(guard, { method: "POST", path: "/collection/maintenance/evidence-retention", token: "secret-1" }).passed,
    true
  );
});

test("未配置 token 时本阶段不强制（灰度）", () => {
  const guard = createInternalWriteTokenGuard({ token: "" });
  assert.equal(runGuard(guard, { method: "POST", path: "/collection/targets" }).passed, true);
});
