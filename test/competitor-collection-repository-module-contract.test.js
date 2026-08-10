const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const {
  createCompetitorCollectionRepository,
} = require("../src/db/repositories/competitor-collection-repository");

test("同行采集 repository façade 组合四个实体模块且不暴露旧重绑入口", () => {
  const repository = createCompetitorCollectionRepository({ query() {} });
  const publicMethods = [
    "upsertTerminalCollectionSession",
    "confirmCollectionSessionValidation",
    "createCollectionWatchTarget",
    "softDeleteCollectionWatchTarget",
    "createManualCollectionRun",
    "claimNextCollectionRun",
    "createIdentityLookup",
    "claimNextIdentityLookup",
  ];
  for (const method of publicMethods) {
    assert.equal(typeof repository[method], "function", `${method} must remain available from the façade`);
  }
  assert.equal("registerOrRebindCollectionSession" in repository, false);

  const root = path.join(__dirname, "..", "src", "db", "repositories");
  const facade = fs.readFileSync(path.join(root, "competitor-collection-repository.js"), "utf8");
  for (const moduleName of [
    "collection-session-repository",
    "watch-target-repository",
    "collection-run-repository",
    "identity-lookup-repository",
  ]) {
    assert.match(facade, new RegExp(moduleName));
  }
});
