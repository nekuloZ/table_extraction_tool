# Browser Session Containers P0 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 为浏览器插件建立可测试的会话容器、插件安装实例和数据连接归属校验，阻止错误浏览器环境向错误直播数据单提交结构化罗盘数据。

**Architecture:** P0 将“浏览器会话容器”作为独立于旧 `capture_executors` 的轻量模型。插件在每个 Chrome Profile 中生成稳定的 `installationId` 与默认共享 `containerId`，服务端保存容器、安装实例和“来源 + 直播间 + 账号”连接归属；罗盘提交时，服务端同时校验数据单范围和容器归属。P0 不创建 `user-data-dir`、不启动本机进程，也不读取页面账号 DOM；这些属于 P1 的本机启动器与创建向导。

**Tech Stack:** Node.js CommonJS、Express、PostgreSQL、Chrome MV3 service worker、`node:test`、Supertest。

---

## Scope and non-goals

P0 只交付以下闭环：

```text
Chrome Profile 中的插件安装
  → 生成 installationId + 默认 shared containerId
  → 向工作台登记
  → 保存罗盘连接时认领容器归属
  → 提交罗盘指标时带 captureContext
  → 工作台按连接、容器和数据单范围校验
```

不做：本机启动器、`user-data-dir` 创建、配对码、容器管理 UI、迁移/删除容器、Cookie 操作、千川页面账号 DOM 识别。

`expectedPageIdentity` 也不在 P0 强制启用。它必须先按 [插件契约的真实 DOM 核查门槛](../plugin-contract.md) 用 WebBridge 确认每个站点的稳定节点，避免再用猜测的 DOM 字段阻断采集。

## Existing code to preserve

- `extensions/qianchuan-material-capture/background.js` 的普通执行器仍使用 `chrome.storage.local`，不能改回旧任务系统。
- 直播大屏连接仍以 `sourceType + roomName + accountName` 去重，运行 URL 仍由“连接当前页”更新。
- `POST /api/live-data-sheets/:id/import` 仍是罗盘结构化数据的正式入口；接播扣减与最终指标继续留在既有直播数据单服务。
- 后端不得保存本机路径、Cookie、token 或密码。

## Data contracts

### Plugin context

```json
{
  "installationId": "install_uuid",
  "container": {
    "id": "container_uuid",
    "label": "默认浏览器",
    "mode": "shared"
  },
  "extensionVersion": "0.1.22"
}
```

### Connection claim

```json
{
  "installationId": "install_uuid",
  "containerId": "container_uuid",
  "sourceType": "compass",
  "roomName": "水泵直播间",
  "accountName": "大号"
}
```

同一 `sourceType + roomName + accountName` 只能属于一个 `containerId`。同容器重复认领为幂等成功；其他容器认领返回 `409`，包含当前已归属的容器标签，但不暴露本机路径。

### Live sheet import context

```json
{
  "metrics": { "liveRevenue": { "value": 1234 } },
  "productName": "",
  "captureContext": {
    "installationId": "install_uuid",
    "containerId": "container_uuid",
    "sourceType": "compass",
    "roomName": "水泵直播间",
    "accountName": "大号"
  }
}
```

`captureContext` 缺失时保留既有手工导入兼容性；只有标记为 `sourceType = compass` 的插件结构化提交才执行容器归属校验。

### Task 1: Write pure domain rules

**Files:**
- Create: `src/domain/browser-session-container.js`
- Create: `test/browser-session-container-domain.test.js`

**Step 1: Write the failing test**

测试以下纯规则：

```js
assert.deepEqual(
  normalizeContainer({ id: "container-a", label: " 罗盘大号 ", mode: "isolated" }),
  { id: "container-a", label: "罗盘大号", mode: "isolated" }
);
assert.throws(
  () => normalizeConnection({ sourceType: "compass", roomName: "", accountName: "大号" }),
  /直播间/
);
assert.equal(
  connectionScopeMatchesSheet(
    { roomName: "水泵直播间", accountName: "大号" },
    { room_name: "水泵直播间", account_name: "大号" }
  ),
  true
);
```

同时覆盖：未知 `mode`、未知 `sourceType`、空 installation/container ID、连接与数据单账号不一致。

**Step 2: Run the test to verify it fails**

Run: `node --test test/browser-session-container-domain.test.js`

Expected: FAIL because the domain module does not exist.

**Step 3: Write minimal implementation**

`src/domain/browser-session-container.js` 只导出：

- `CONTAINER_MODES = new Set(["shared", "isolated"])`
- `SOURCE_TYPES = new Set(["compass", "qianchuan", "buyin"])`
- `normalizeContainer(input)`
- `normalizeInstallation(input)`
- `normalizeConnection(input)`
- `connectionScopeMatchesSheet(connection, sheet)`

所有函数只做文本归一、白名单验证和范围比较，不访问数据库、不生成 UUID、不读取 HTTP 请求。

**Step 4: Run the test to verify it passes**

Run: `node --test test/browser-session-container-domain.test.js`

Expected: PASS.

**Step 5: Commit**

```bash
git add src/domain/browser-session-container.js test/browser-session-container-domain.test.js
git commit -m "feat: add browser session domain rules"
```

### Task 2: Add durable container, installation, and connection storage

**Files:**
- Modify: `src/db/migrations.js`
- Create: `src/db/repositories/browser-session-container-repository.js`
- Modify: `src/db/index.js`
- Create: `test/browser-session-container-repository.test.js`

**Step 1: Write the failing repository tests**

Use `test-support/fake-pool.cjs` and assert SQL behavior for:

1. Registering the same container/installation twice uses upsert and does not create duplicates.
2. Claiming an unowned connection inserts it.
3. Claiming the same connection from the same container is idempotent.
4. Claiming it from another container returns the existing row as a conflict result, without overwriting it.
5. `getConnection` reads by `source_type + room_name + account_name`.

**Step 2: Run the test to verify it fails**

Run: `node --test test/browser-session-container-repository.test.js`

Expected: FAIL because the repository does not exist.

**Step 3: Add migration and repository**

Append idempotent migration statements after the existing capture migrations:

```sql
CREATE TABLE IF NOT EXISTS browser_session_containers (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('shared', 'isolated')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS browser_plugin_installations (
  id TEXT PRIMARY KEY,
  container_id TEXT NOT NULL REFERENCES browser_session_containers(id),
  extension_version TEXT NOT NULL DEFAULT '',
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS browser_session_connections (
  source_type TEXT NOT NULL CHECK (source_type IN ('compass', 'qianchuan', 'buyin')),
  room_name TEXT NOT NULL,
  account_name TEXT NOT NULL,
  container_id TEXT NOT NULL REFERENCES browser_session_containers(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (source_type, room_name, account_name)
);
```

Implement repository methods `registerInstallation`, `claimConnection`, and `getConnection`. `claimConnection` must use one transaction: read the existing row with a lock, return it unchanged when another container owns it, otherwise insert/update only timestamps.

Expose the repository as `browserSessionContainerRepository` in `createDatabase`.

**Step 4: Run repository tests**

Run: `node --test test/browser-session-container-repository.test.js`

Expected: PASS.

**Step 5: Commit**

```bash
git add src/db/migrations.js src/db/index.js src/db/repositories/browser-session-container-repository.js test/browser-session-container-repository.test.js
git commit -m "feat: persist browser session containers"
```

### Task 3: Add browser-session service and HTTP boundary

**Files:**
- Create: `src/services/browser-session-container-service.js`
- Create: `src/routes/browser-session-containers.js`
- Modify: `server.js`
- Modify: `src/app.js`
- Create: `test/browser-session-container-service.test.js`
- Create: `test/browser-session-container-route.test.js`

**Step 1: Write failing service tests**

Use an in-memory repository and verify:

- `registerInstallation` normalizes and persists container + installation.
- `claimConnection` rejects with status `409` when a different container owns the same source scope.
- `assertCompassSubmission` rejects a container mismatch, rejects room/account mismatch against the live sheet, and accepts the matching scope.
- No service return value contains a local path or browser credential field.

**Step 2: Write failing route tests**

Using Supertest, cover:

```text
POST /api/browser-sessions/register       → 201
POST /api/browser-sessions/connections    → 201, then 200 for same owner
POST /api/browser-sessions/connections    → 409 for different owner
```

**Step 3: Implement minimal service and route**

The service owns business behavior:

- `registerInstallation({ container, installation })`
- `claimConnection({ installationId, containerId, sourceType, roomName, accountName })`
- `assertCompassSubmission({ captureContext, sheet })`

`assertCompassSubmission` must:

1. Return immediately for a missing `captureContext`, preserving manual import compatibility.
2. Require `sourceType === "compass"` for plugin-enforced context.
3. Check connection room/account equals the target sheet.
4. Check the saved connection belongs to `captureContext.containerId`.
5. Check the installation is registered to the same container.

The route only maps request/response and must not duplicate these rules. Wire `browserSessionContainerService` and `browserSessionContainerRouter` in `server.js` and `src/app.js` at `/api/browser-sessions`.

**Step 4: Run service and route tests**

Run: `node --test test/browser-session-container-service.test.js test/browser-session-container-route.test.js`

Expected: PASS.

**Step 5: Commit**

```bash
git add src/services/browser-session-container-service.js src/routes/browser-session-containers.js server.js src/app.js test/browser-session-container-service.test.js test/browser-session-container-route.test.js
git commit -m "feat: add browser session registration api"
```

### Task 4: Enforce the server-side scope during structured Compass import

**Files:**
- Modify: `src/routes/live-data-sheets.js`
- Modify: `src/services/live-data-sheet-service.js`
- Modify: `server.js`
- Modify: `test/live-data-sheet-service.test.js`
- Create: `test/live-data-sheet-browser-session.test.js`

**Step 1: Write the failing tests**

Add test cases that invoke `importMetrics` with `captureContext`:

- Matching Compass connection imports raw metrics normally.
- The same room but different account fails with a readable `409` error.
- A source owned by another container fails with a readable `409` error.
- Existing manual import with no `captureContext` still succeeds unchanged.

**Step 2: Run the targeted tests to verify failure**

Run: `node --test test/live-data-sheet-service.test.js test/live-data-sheet-browser-session.test.js`

Expected: FAIL because import does not yet forward or validate `captureContext`.

**Step 3: Implement minimal wiring**

- Extend `createLiveDataSheetService` dependency injection with optional `browserSessionContainerService`.
- In `importMetrics`, load the target sheet first, call `assertCompassSubmission({ captureContext, sheet })` before replacing normalized metrics, then retain the existing normalization, continuation, and recalculation path unchanged.
- Forward `req.body.captureContext` from `src/routes/live-data-sheets.js`.
- Inject the new service in `server.js`.

Do not persist `captureContext` into metric fields. Audit/diagnostic persistence belongs only to capture logs until an explicit data provenance schema is designed.

**Step 4: Run tests**

Run: `node --test test/live-data-sheet-service.test.js test/live-data-sheet-browser-session.test.js`

Expected: PASS.

**Step 5: Commit**

```bash
git add src/routes/live-data-sheets.js src/services/live-data-sheet-service.js server.js test/live-data-sheet-service.test.js test/live-data-sheet-browser-session.test.js
git commit -m "feat: validate browser container on compass import"
```

### Task 5: Give each plugin installation a stable local context

**Files:**
- Create: `extensions/qianchuan-material-capture/browser-session-context.js`
- Modify: `extensions/qianchuan-material-capture/background.js`
- Modify: `extensions/qianchuan-material-capture/manifest.json`
- Create: `test/browser-session-context.test.js`
- Modify: `test/live-dashboard-plugin-contract.test.js`

**Step 1: Write failing pure plugin-context tests**

Require the new UMD helper in Node and test:

- First initialization creates distinct non-empty `installationId` and `container.id` values.
- Reinitialization preserves stored values.
- Legacy sources missing `sessionContainerId` are migrated to the current container ID in memory.
- A source whose `sessionContainerId` differs from the current context is incompatible.

**Step 2: Run the test to verify it fails**

Run: `node --test test/browser-session-context.test.js`

Expected: FAIL because the helper does not exist.

**Step 3: Implement the helper and background integration**

Create a small dependency-free UMD module exporting pure normalizers and use `importScripts("browser-session-context.js")` at the top of the MV3 background worker.

In `background.js`:

- Store the context under a new `chrome.storage.local` key, for example `browserSessionContext`.
- Generate identifiers with `crypto.randomUUID()` only when absent.
- Treat every existing Profile as its own `shared` container initially, labelled `默认浏览器`.
- Register the context with `POST /api/browser-sessions/register` after workbench configuration is available, and before claiming a connection or submitting Compass metrics.
- Add `sessionContainerId` to `normalizeLiveDashboardDataSource` and legacy migration.
- When `LIVE_DASHBOARD_SOURCE_SAVE` saves a Compass/Qianchuan connection, call the claim endpoint first. Persist the local source only after server acceptance; surface `409` without overwriting the existing owner.
- Preserve existing `chrome.storage.local` data and current executor URL behavior.

Do not add `cookies`, `nativeMessaging`, broad file permissions, or any credential-related permission to `manifest.json` in P0.

**Step 4: Add contract assertions and run plugin tests**

Run:

```bash
node --check extensions/qianchuan-material-capture/browser-session-context.js
node --check extensions/qianchuan-material-capture/background.js
node --test test/browser-session-context.test.js test/live-dashboard-plugin-contract.test.js
```

Expected: PASS.

**Step 5: Commit**

```bash
git add extensions/qianchuan-material-capture/browser-session-context.js extensions/qianchuan-material-capture/background.js extensions/qianchuan-material-capture/manifest.json test/browser-session-context.test.js test/live-dashboard-plugin-contract.test.js
git commit -m "feat: bind plugin sources to browser sessions"
```

### Task 6: Send context with Compass submissions and fail visibly on mismatch

**Files:**
- Modify: `extensions/qianchuan-material-capture/live-dashboard-submission.js`
- Modify: `extensions/qianchuan-material-capture/background.js`
- Modify: `extensions/qianchuan-material-capture/content-script.js`
- Modify: `test/live-dashboard-submission.test.js`
- Modify: `test/live-dashboard-plugin-contract.test.js`

**Step 1: Write failing submission tests**

Add fixtures for:

- A successful submission body contains only `installationId`, `containerId`, `sourceType`, `roomName`, and `accountName` under `captureContext`.
- The body never contains `cookie`, `token`, `password`, `userDataDir`, or local file paths.
- A 409 response produces the drawer state `connection_scope_mismatch` and does not mark the submission successful.

**Step 2: Run tests to verify failure**

Run: `node --test test/live-dashboard-submission.test.js test/live-dashboard-plugin-contract.test.js`

Expected: FAIL because submissions do not yet include browser-session context.

**Step 3: Implement minimal submission changes**

- Build `captureContext` in `background.js` from the current browser session context plus selected local connection.
- Pass it into the existing `live-dashboard-submission.js` request builder.
- Keep the existing `scheduleEntryId + liveRoomId + liveStartTime` dedupe key unchanged.
- Translate HTTP 409 to a concise drawer message: `当前浏览器容器不属于此连接，请打开已分配浏览器。`
- Do not change metric parsing, submission timing, scheduler selection, or data-sheet calculations.

**Step 4: Run targeted tests**

Run:

```bash
node --test test/live-dashboard-submission.test.js test/live-dashboard-bridge.test.js test/live-dashboard-network-bridge.test.js test/live-dashboard-plugin-contract.test.js
```

Expected: PASS.

**Step 5: Commit**

```bash
git add extensions/qianchuan-material-capture/live-dashboard-submission.js extensions/qianchuan-material-capture/background.js extensions/qianchuan-material-capture/content-script.js test/live-dashboard-submission.test.js test/live-dashboard-plugin-contract.test.js
git commit -m "feat: guard compass submissions by browser session"
```

### Task 7: Update contracts and run the full P0 regression suite

**Files:**
- Modify: `docs/plugin-contract.md`
- Modify: `extensions/qianchuan-material-capture/README.md`
- Modify: `docs/api-contract.md`
- Modify: `docs/architecture.md`

**Step 1: Document the contract**

Add:

- Session container vs data connection distinction.
- `shared` default behavior and why the server has no local browser path or credentials.
- The registration, connection claim, and import validation APIs.
- The P0 limitation: no `user-data-dir` creator or pair-code guide yet.
- The exact 409 remediation path for an incorrectly assigned browser container.

**Step 2: Run regression tests**

Run:

```bash
node --test test/browser-session-container-domain.test.js test/browser-session-container-repository.test.js test/browser-session-container-service.test.js test/browser-session-container-route.test.js test/live-data-sheet-service.test.js test/live-data-sheet-browser-session.test.js test/browser-session-context.test.js test/live-dashboard-bridge.test.js test/live-dashboard-network-bridge.test.js test/live-dashboard-submission.test.js test/live-dashboard-plugin-contract.test.js test/plugin-contract.test.js
npm run build:dashboard
```

Expected: all tests pass and the dashboard build completes. Do not run `npm test` until the targeted suite passes, because it triggers the dashboard build first and obscures targeted failures.

**Step 3: Manual acceptance**

1. Load the plugin in the current browser profile and open a Compass page.
2. Save `罗盘 + 水泵直播间 + 大号`; verify server registers the shared container and claims the connection.
3. Submit a fresh snapshot; verify normal live-data-sheet import succeeds.
4. Load the plugin in a second Chrome Profile, attempt to claim the same Compass connection; verify the drawer reports the existing container conflict and does not overwrite it.
5. Confirm no server payload, database row, plugin log, or UI displays Cookie, token, password, or a local profile directory.

**Step 4: Commit**

```bash
git add docs/plugin-contract.md extensions/qianchuan-material-capture/README.md docs/api-contract.md docs/architecture.md
git commit -m "docs: document browser session container contract"
```

## Final acceptance checklist

- [ ] Existing default Chrome setup continues to work without new user action.
- [ ] A plugin installation has stable local installation/container IDs after browser restart.
- [ ] Server connection ownership is idempotent for the same container and refuses a different container.
- [ ] A Compass import cannot write when its connection scope or container conflicts with the target sheet.
- [ ] Manual live-data-sheet imports still work without `captureContext`.
- [ ] No Cookie, token, password, `user-data-dir`, or arbitrary launcher command appears in the data contract.
- [ ] P0 changes do not use or revive the legacy capture-task lifecycle.

