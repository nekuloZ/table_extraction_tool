const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

test("Docker 镜像包含运行时根目录依赖", () => {
  const dockerfile = fs.readFileSync(
    path.join(__dirname, "..", "Dockerfile"),
    "utf8"
  );

  assert.doesNotMatch(dockerfile, /comparison\.html/);
  assert.doesNotMatch(dockerfile, /COPY code\.html/);
  assert.doesNotMatch(dockerfile, /COPY schedule\.html/);
  assert.doesNotMatch(dockerfile, /COPY streamers\.html/);
  assert.match(dockerfile, /COPY server\.js data-processing\.js \.\//);
  assert.match(dockerfile, /COPY scripts \.\/scripts/);
  assert.match(
    dockerfile,
    /COPY --from=builder \/build\/dist \.\/frontend\/dashboard\/dist/
  );
  assert.match(dockerfile, /puppeteer-core/);
});
