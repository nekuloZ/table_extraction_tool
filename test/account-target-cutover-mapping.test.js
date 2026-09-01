const assert = require("node:assert/strict");
const test = require("node:test");

const {
  readOptions,
} = require("../scripts/apply-account-target-cutover-mapping");

test("账号切换回填默认仅面向约定的 2026-09-01 生效日且必须显式 apply", () => {
  assert.deepEqual(readOptions([]), { apply: false, effectiveFrom: "2026-09-01" });
  assert.deepEqual(readOptions(["--apply", "--effective-from", "2026-09-03"]), {
    apply: true,
    effectiveFrom: "2026-09-03",
  });
  assert.throws(() => readOptions(["--effective-from", "2026/09/01"]), /YYYY-MM-DD/);
});
