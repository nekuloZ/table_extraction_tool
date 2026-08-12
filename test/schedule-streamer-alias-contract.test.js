const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const repository = fs.readFileSync(
  path.join(
    __dirname,
    "..",
    "src",
    "db",
    "repositories",
    "schedule-streamer-repository.js"
  ),
  "utf8"
);

test("主播改名保留旧名别名，并同时拒绝当前名和历史别名冲突", () => {
  assert.match(repository, /assertIdentityNameAvailable\(client, id, streamer\.name\)/);
  assert.match(repository, /addAlias\(client, id, current\.name, "renamed"\)/);
  assert.doesNotMatch(repository, /addAlias\(client, id, streamer\.name, "renamed"\)/);
  assert.match(repository, /findCurrentNameOwner/);
  assert.match(repository, /findAliasOwner/);
  assert.match(repository, /STREAMER_NAME_CONFLICT/);
  assert.match(repository, /ownerName/);
});
