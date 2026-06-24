const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

test("Docker 镜像包含运行时根目录依赖", () => {
  const dockerfile = fs.readFileSync(
    path.join(__dirname, "..", "Dockerfile"),
    "utf8"
  );

  assert.match(
    dockerfile,
    /COPY code\.html schedule\.html streamers\.html comparison\.html server\.js data-processing\.js \.\//
  );
  assert.match(dockerfile, /COPY scripts \.\/scripts/);
  assert.match(dockerfile, /puppeteer-core/);
});
