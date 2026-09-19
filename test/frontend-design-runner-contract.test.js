const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const runnerPath = path.join(root, "scripts", "verify-frontend-design.js");

function loadRunner() {
  assert.equal(
    fs.existsSync(runnerPath),
    true,
    "缺少 scripts/verify-frontend-design.js"
  );
  delete require.cache[require.resolve(runnerPath)];
  return require(runnerPath);
}

test("视觉 runner 生成已确认的 smoke/full/详情/状态矩阵", () => {
  const runner = loadRunner();
  const successCases = runner.buildSuccessCases();
  const detailCases = runner.buildDetailCases();
  const stateCases = runner.buildStateCases();
  const customPeriodCases = runner.buildComparisonCustomPeriodCases();
  const smokeCases = runner.buildSmokeCases();
  const fullCases = runner.buildCases("full");

  assert.equal(successCases.length, 80);
  assert.equal(detailCases.length, 12);
  assert.equal(stateCases.length, 36);
  assert.equal(customPeriodCases.length, 4);
  assert.equal(smokeCases.length, 31);
  assert.equal(new Set(successCases.map((item) => item.id)).size, 80);
  assert.equal(successCases.some((item) => item.id.includes("streamer-comparison-self")), true);
  assert.deepEqual(
    [...new Set(stateCases.map((item) => item.mode))].sort(),
    [
      "filter-empty",
      "first-error",
      "loading",
      "partial",
      "stale-refresh-error",
      "system-empty",
    ]
  );
  const isComparisonChainsEmpty = (item) => (
    item.target === "comparison" && item.mode === "comparison-chains-empty"
  );
  assert.equal(smokeCases.some(isComparisonChainsEmpty), true);
  assert.equal(fullCases.some(isComparisonChainsEmpty), true);
  assert.equal(smokeCases.some((item) => item.kind === "streamer-current-only"), true);
  assert.equal(fullCases.some((item) => item.kind === "streamer-current-only"), true);
  assert.equal(fullCases.some((item) => item.kind === "comparison-custom-period"), true);
  assert.equal(
    customPeriodCases.every((item) => item.route.includes("dateRangeType=custom")),
    true
  );
});

test("视觉 runner 只负责验证，并保证浏览器和预览服务 finally 清理", () => {
  const source = fs.existsSync(runnerPath)
    ? fs.readFileSync(runnerPath, "utf8")
    : "";

  assert.match(source, /require\(["']puppeteer-core["']\)/);
  assert.match(source, /demo:build/);
  assert.match(source, /function childProcessOptions/);
  assert.equal((source.match(/childProcessOptions\(/g) || []).length, 3);
  assert.match(source, /finally\s*\{/);
  assert.match(source, /closeBrowser/);
  assert.match(source, /stopPreview/);
  assert.match(source, /const bundleDir = path\.join\(outputDir, "_bundle"\)/);
  assert.match(source, /startPreview\(bundleDir\)/);
  assert.match(source, /"--outDir",\s*bundleDir/);
  assert.match(source, /removeBundleDirectory\(bundleDir\)/);
  assert.match(source, /const VITE_CLI/);
  assert.match(
    source,
    /spawn\(\s*process\.execPath,\s*\[\s*VITE_CLI,\s*"preview"/
  );
  assert.match(source, /childProcessOptions\(\{[\s\S]*shell: false/);
  assert.match(
    source,
    /async function stopPreview[\s\S]*child\.kill\("SIGTERM"\)[\s\S]*spawnSync\("taskkill"/
  );
  assert.match(source, /contact-sheet\.html/);
  assert.match(source, /report\.json/);
  assert.doesNotMatch(source, /deploy\.sh|scripts[\\/]deploy/);
});

test("root scripts 和前端文档登记两级视觉门槛", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const design = fs.readFileSync(path.join(root, "design.md"), "utf8");
  const reuse = fs.readFileSync(
    path.join(root, "docs", "frontend-component-reuse.md"),
    "utf8"
  );

  assert.equal(
    pkg.scripts["verify:frontend-design:smoke"],
    "node scripts/verify-frontend-design.js --smoke"
  );
  assert.equal(
    pkg.scripts["verify:frontend-design"],
    "node scripts/verify-frontend-design.js --full"
  );
  assert.match(design, /verify:frontend-design:smoke/);
  assert.match(design, /verify:frontend-design/);
  assert.match(reuse, /MaterialsLedgerStrip/);
  assert.match(reuse, /CompetitorTaskDrawer/);
  assert.match(reuse, /desktop.*mobile.*偏好/s);
});

test("视觉审计定位首个有效内容，并忽略 demo 已知的占位资源", () => {
  const runner = loadRunner();
  const source = fs.readFileSync(runnerPath, "utf8");

  assert.match(source, /main\.querySelectorAll\("\*"\)/);
  assert.match(source, /\[aria-busy='true'\]/);
  assert.doesNotMatch(source, /document\.documentElement\.style\.zoom/);
  assert.deepEqual(
    runner.resolveAuditViewport({ width: 1440, height: 1000 }, 2),
    { width: 720, height: 500, deviceScaleFactor: 2 }
  );
  assert.deepEqual(
    runner.resolveAuditViewport({ width: 390, height: 844 }, 2),
    { width: 320, height: 422, deviceScaleFactor: 2 }
  );
  assert.equal(runner.allowHttpFailure("http://127.0.0.1/api/events"), true);
  assert.equal(
    runner.allowHttpFailure("http://127.0.0.1/api/snapshots/10002/image"),
    true
  );
  assert.equal(runner.allowHttpFailure("http://127.0.0.1/api/snapshots/10002"), false);
  assert.match(source, /exerciseDataSheetWorkbench/);
  assert.match(source, /comparison entry must show summary, account list, then unselected object workspace/);
  assert.match(source, /account selection changed scope totals or did not populate the matrix/);
  assert.match(source, /streamer-comparison\?productId=901/);
  assert.doesNotMatch(source, /streamer-comparison\?roomId=/);
  assert.match(source, /object\/dimension switch changed overall summary/);
  assert.match(source, /empty evidence exposes stale sheet links/);
  assert.match(source, /performance drawer contract regression/);
  assert.match(source, /panel\.getBoundingClientRect\(\)\.right - innerWidth/);
  assert.match(source, /performance presentation issued extra requests/);
  assert.match(source, /could not switch data sheet to week view/);
  assert.match(source, /mobile week view did not render seven vertical day sections/);
});

test("同行账本视觉门禁覆盖单图标、父子网格和移动端滚动", () => {
  const source = fs.readFileSync(runnerPath, "utf8");

  assert.match(source, /auditCompetitorLedgerPresentation/);
  assert.match(source, /reportCompetitorLedgerPresentationFailures/);
  assert.match(source, /data-table-scope="root"/);
  assert.match(source, /data-table-scope="child-evidence"/);
  assert.match(source, /sortIconsSingle/);
  assert.match(source, /sortPseudoContentClear/);
  assert.match(source, /parentBordersComplete/);
  assert.match(source, /evidenceBordersComplete/);
  assert.match(source, /parentHasVerticalScroll/);
  assert.match(source, /evidenceHasVerticalScroll/);
  assert.match(source, /item\.viewport === "mobile"/);
  assert.match(source, /ledger-expanded\.png/);
});
