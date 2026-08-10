const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const CaptureLabPageAdapter = require(path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture",
  "capture-lab-page-adapter.js"
));

test("千川素材页面适配器将可选 AIGC 标签限制在自身领域", () => {
  const adapter = CaptureLabPageAdapter.create({
    optionalMaterialTabs: new Set(["aigc"]),
  });

  assert.equal(adapter.isOptionalMaterialTab("aigc"), true);
  assert.equal(adapter.isOptionalMaterialTab("video"), false);
});
