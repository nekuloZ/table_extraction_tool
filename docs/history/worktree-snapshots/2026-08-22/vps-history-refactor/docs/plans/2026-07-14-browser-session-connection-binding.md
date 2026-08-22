# Browser Session Connection Binding Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Keep browser sessions and data connections visibly separate: sessions own local login state; connections own `platform + room + account + URL`, and are explicitly bindable, unbindable, and reopenable through the correct local session.

**Architecture:** Keep browser sessions as local login containers and connections as server-side business identities (`sourceType + roomName + accountName`). A connection has one optional owning container. The server owns policy validation; the plugin only presents eligible choices and drives the native-session pairing/opening flow.

**Tech Stack:** Node.js, Express routes, repository/service layer, Chrome extension background/content script, Chrome Native Messaging browser session agent, `node:test`.

---

### Task 1: Express the binding policy as a pure domain rule

**Files:**
- Create: `src/services/browser-session-connection-policy.js`
- Create: `test/browser-session-connection-policy.test.js`

**Step 1: Write failing tests**

Cover the approved rules:

```js
test("a session accepts one compass connection", () => {});
test("a session accepts multiple qianchuan connections", () => {});
test("a session with compass or qianchuan rejects douyin shop", () => {});
test("a shop-only session rejects compass and qianchuan", () => {});
```

**Step 2: Run the test to verify it fails**

Run: `node --test test/browser-session-connection-policy.test.js`

Expected: module not found or missing API.

**Step 3: Write minimal implementation**

Export a pure `validateSessionConnectionBinding(existingConnections, candidate)` returning an explicit decision code and user-safe reason. Do not query SQL or inspect the current Chrome profile here.

**Step 4: Run the test to verify it passes**

Run: `node --test test/browser-session-connection-policy.test.js`

**Step 5: Commit**

Commit only the policy and its tests if the worktree is otherwise safe to stage.

### Task 2: Add connection lifecycle actions to the server

**Files:**
- Modify: `src/db/repositories/browser-session-container-repository.js`
- Modify: `src/services/browser-session-container-service.js`
- Modify: `src/routes/browser-session-containers.js`
- Modify: `test/browser-session-container-repository.test.js`
- Modify: `test/browser-session-container-service.test.js`
- Modify: `test/browser-session-container-route.test.js`

**Step 1: Write failing tests**

Cover:

```js
test("binding rejects a second compass connection in the same session", async () => {});
test("binding permits more than one qianchuan connection in the same session", async () => {});
test("unbinding clears container and page URL but preserves connection scope", async () => {});
test("opening a connection returns its owning session and saved page URL", async () => {});
```

**Step 2: Run the tests to verify they fail**

Run: `node --test test/browser-session-container-repository.test.js test/browser-session-container-service.test.js test/browser-session-container-route.test.js`

**Step 3: Write minimal implementation**

- Add `POST /api/browser-sessions/connections/unbind`.
- Keep the existing unique business connection identity.
- Clear only `container_id`, `page_url`, and runtime ownership fields when unbinding; preserve source type, room, and account.
- Call the pure policy before a claim or migration.
- Keep the existing `GET /connections` response sufficient for opening its owner session.

**Step 4: Run the tests to verify they pass**

Run the same command.

### Task 3: Support pending session selection and new isolated sessions in the plugin

**Files:**
- Modify: `extensions/qianchuan-material-capture/background.js`
- Modify: `extensions/qianchuan-material-capture/browser-session-launcher-client.js` only if a missing native request is required
- Modify: `test/live-dashboard-plugin-contract.test.js`
- Modify: `test/plugin-contract.test.js`

**Step 1: Write failing tests**

Cover plugin message contracts for:

```js
test("a new connection can create an isolated session before opening its platform page", () => {});
test("an existing connection can open its stored page in its owning session", () => {});
test("unbinding does not delete the local account session", () => {});
```

**Step 2: Run the tests to verify they fail**

Run: `node --test test/live-dashboard-plugin-contract.test.js test/plugin-contract.test.js`

**Step 3: Write minimal implementation**

- Use the native agent to create/open the session.
- Reserve an unbound connection first, then use a one-time Native Messaging pairing page to record the actual independent Chrome Profile before opening the platform.
- Do not send or persist cookies, passwords, tokens, or profile paths.
- Expose `LIVE_DASHBOARD_CONNECTION_OPEN_OWNER` and `LIVE_DASHBOARD_CONNECTION_UNBIND` messages.

**Step 4: Run the tests to verify they pass**

Run the same command.

### Task 4: Redesign only the extension drawer connection controls

**Files:**
- Modify: `extensions/qianchuan-material-capture/content-script.js`
- Modify: `test/live-dashboard-plugin-contract.test.js`

**Step 1: Write failing contract tests**

Require:

- `添加连接` includes session choice: current, eligible existing, new isolated.
- The current-page bind action is only shown for the current session.
- The connection header shows its owner session; controls expose `打开会话`, `更新网址`, and `解除绑定` without navigating by session.

**Step 2: Run the test to verify it fails**

Run: `node --test test/live-dashboard-plugin-contract.test.js`

**Step 3: Implement the smallest usable interaction**

- Filter incompatible sessions and show their rule reason.
- Opening an owner session never changes the current browser's selected session.
- Unbind returns the selected connection to a neutral, unbound state.
- Do not modify any file under `frontend/dashboard`.

**Step 4: Run the test to verify it passes**

Run the same command.

### Task 5: Update plugin documentation and verify the full flow

**Files:**
- Modify: `docs/plugin-contract.md`
- Modify: `extensions/qianchuan-material-capture/README.md`

**Step 1: Document the workflow**

Document current-session binding, new isolated-session pairing, open-owner behavior, unbind behavior, and the platform policy matrix.

**Step 2: Run focused verification**

Run:

```powershell
node --test test/browser-session-connection-policy.test.js test/browser-session-container-repository.test.js test/browser-session-container-service.test.js test/browser-session-container-route.test.js test/live-dashboard-plugin-contract.test.js test/plugin-contract.test.js
```

**Step 3: Manual verification**

1. Add a Compass connection to a clean session.
2. Confirm a second Compass connection is unavailable for that session.
3. Add two Qianchuan connections to that same session.
4. Confirm a Douyin shop session is isolated from Compass/Qianchuan choices.
5. Use `打开已绑定会话` and verify the stored URL opens in the owner container.
6. Unbind a connection and rebind it from the current browser without deleting its historical data.
