# Engineering Implementation Plan: 账号唯一连接与数据单路由

Status: WAVE 3 LOCAL IMPLEMENTATION AND TEST GATE COMPLETE — PRODUCTION MIGRATION/DEPLOY, PACKAGE DISTRIBUTION, AND ROLLOUT PENDING
Date: 2026-09-01
Source design: [`2026-09-01-账号唯一连接与数据单路由-office-hours-design.md`](./2026-09-01-账号唯一连接与数据单路由-office-hours-design.md) (APPROVED)

## Objective

把浏览器插件的连接身份收敛为唯一的 `sourceType + accountId`，并让每次上传只指向一张实际直播数据单。一个账号可以被多个直播间排班使用；插件不再为每个直播间建立重复连接，也不按直播间猜测上传目标。

本计划按可回滚的四个交付波次拆分：先盘点与兼容地基，再收敛连接与租约，再固化采集目标接口，最后更新插件并以两台机器灰度验收。任何一个 Gate 未通过，后续波次都不开始，生产保持旧路径。

## Invariants

```text
live_accounts.id (accountId, globally unique)
        |
        +-- room_available_accounts (room_id, account_id)  [many-to-many, scheduling only]
        |
        +-- browser_session_connections (source_type, account_id) [one canonical connection]
        |           |
        |           +-- one active lease by connection_id
        |
        +-- live_data_sheets (room_id, account_id, actual interval, revision)
                    |
                    +-- the only plugin upload target
```

- A plugin can auto-upload only when exactly one current/previous-business-day data sheet for its `accountId` contains `capturedAt` in `[startsAt, endsAt)`.
- `roomId` is read only from the chosen data sheet. Plugin-provided room fields are display snapshots and can never alter ownership.
- 0 or multiple candidates preserve the capture and require manual selection of a server-returned **data sheet**, never of a room.
- One canonical connection has at most one active device lease. Legacy room-key calls resolve to that canonical connection before lease or upload validation.
- Schedule create/update, actual-time save, and continuation creation reject overlapping effective intervals for the same `accountId`, even when rooms differ.
- A failure, retry, stale revision, or rollout rollback must not delete raw capture evidence or write a second metric input.

## What Already Exists

| Area | Current verified fact | Consequence for this work |
| --- | --- | --- |
| Canonical connection | `browser_session_connections` already has `connection_id`, `account_id`, and a partial unique index on `(source_type, account_id)`. The container claim service can reuse one container for the same account. | Extend the existing canonical row; do not create an account-to-room connection table. |
| Lease | `browser_session_connection_leases` is still keyed by `(source_type, room_name, account_name)`. | This must move behind `connection_id`; otherwise the same account can obtain two room-specific leases. |
| Targeting | `plugin-account-target-service` already resolves candidate **live data sheets**, signs a short token with account/connection/time/revision/basis, and revalidates on submission. | Keep this security model; expand it to persistent captures and 0/1/N manual flows. |
| Raw input audit | `sheet_input_versions` permits an unassigned live root input and has root idempotency plus review events. | Reuse it for raw payload/evidence and input adoption. Do not add a second raw-payload ledger. |
| Upload audit | `browser_session_upload_attempts` already records connection/account/target/revision/basis/selection data. | Add `capture_id` and canonical context to this existing audit trail instead of a new attempt log. |
| Actual lifecycle | Live data sheets already distinguish schedule projection from actual context, support continuation segments, and preserve metric versions. | Route only to these sheets; no schedule row becomes an upload target. |
| Rollout | `browser_session_account_target_rollout` and two-device capability/rebind/smoke checks already exist; rollout is currently opt-in. | Keep `account_target_v1` disabled until final Gate 4. |

## Explicitly Not in Scope

- No automatic merge of same-name accounts; no historic account identity guesswork.
- No rewrite of historical schedules, data sheets, uploaded metrics, reports, or exports.
- No change to the scheduling UI/domain beyond enforcing the already-approved same-account interval rule at its write boundaries.
- No new data-metrics model, no report refactor, and no support for selecting a room as an upload target.
- No production deploy, rollout enablement, or browser extension distribution under this plan alone.

## Delivery Sequence and Rollback Boundary

```text
Wave 0: audit only
    Gate 0 -> Wave 1: schema + canonical connection/lease compatibility
                Gate 1 -> Wave 2: capture lifecycle + server APIs
                              Gate 2 -> Wave 3: plugin/UI + legacy fallback
                                            Gate 3 -> Wave 4: two-machine staged acceptance
                                                          Gate 4 -> explicit production enable decision

Rollback:
  Gate 1/2/3 failure: keep `account_target_v1=false`; old room-key API reaches alias resolver.
  Gate 4 failure: disable rollout flag; preserve captures/audit rows and retry via legacy-compatible path.
  Never rollback by deleting a migration, input version, capture, or upload attempt.
```

## Wave 0 — Read-only Migration Inventory

**Purpose:** determine which rows can safely become canonical and prove that the migration will not invent an identity or hide a same-account interval conflict.

### Deliverables

1. Add a read-only migration-audit script, for example `scripts/audit-account-target-migration.js`, plus a machine-readable JSON report. It must enumerate:
   - all legacy `(source_type, room_name, account_name)` connection keys;
   - their `connection_id`, `account_id`, `container_id`, owner device, rebound/smoke dates and active lease;
   - every active lease that would collapse onto the same future `connection_id`;
   - `live_accounts` candidates for every non-null name, separating unique, missing and ambiguous matches;
   - active/future schedule entries and actual data sheets lacking `account_id`;
   - same-`accountId` effective interval overlaps, including cross-room and cross-midnight cases;
   - current plugin installations/capabilities/rebind/smoke readiness for the two authorised machines.
2. Add a deterministic `--verify` mode that exits non-zero on: duplicate canonical identity, more than one active lease per intended canonical connection, an ambiguous/missing identity proposed for account-target rollout, or an overlapping actual interval.
3. Save the production report outside source control (operator artifact); commit only anonymised fixture expectations and script documentation.

### Rules

- A historical name-only record remains `legacy_only`. The audit may report it, but must not alter it.
- Migration candidates must be based on the existing confirmed `account_id`; a text name is never sufficient evidence to create a global identity.
- An existing conflict blocks only affected accounts from `account_target_v1`; it does not stop the legacy system for unrelated accounts.

### Gate 0 — required evidence

- The audit report is generated against the intended production database with a date/time and counts.
- All candidate canonical connections have exactly one confirmed `accountId`, or are explicitly listed as `legacy_only`.
- There is a reviewed remediation list for every active duplicate lease and every overlap. No data write is performed by this gate.

### Wave 0 execution record — 2026-09-01

- Delivered `scripts/audit-account-target-migration.js` and focused fixtures. The script is read-only, reuses the effective account-interval domain helper, supports a full JSON report, `--summary`, and deterministic `--verify` conflict checks.
- **Explicit cutover:** only `schedule_date` / `business_date >= 2026-09-01` are candidates for account-target mapping. Earlier schedule/data-sheet rows, including pre-cutover cross-day sessions, stay on the legacy path and are never backfilled by this work.
- Production read-only run at `2026-09-01T11:56:35.834Z`: rollout disabled; all 16 existing connections remain explicitly `legacy_only` because a connection has no business date and some retain a renamed-room key. No canonical identity conflict, active-lease conflict, or confirmed effective-interval overlap was found.
- Identity review result for the cutover window: the 12 future schedule entries and 14 active/pending data sheets form 7 unique room-scoped candidates; missing and ambiguous candidates are both 0. The candidate resolver first requires an explicit room-account relationship, then chooses the shortest unique display-name suffix (`小号` resolves to `吹风机小号`, never `吹风机小小号`). It is audit evidence only; this wave writes no `account_id`.
- Capability review result: 3 authorised devices are visible and 1 currently reports `account_target_v1`; gray rollout remains disabled until the later two-machine gate.
- **Gate decision:** Gate 0 is passed for the agreed 2026-09-01 cutover. Wave 1 may implement the additive canonical/alias path; it must retain all legacy connection aliases and must apply the audited cutover mapping only through the reviewed production migration step.

## Wave 1 — Canonical Connection and Lease Migration

**Purpose:** make `connectionId` the operational identity while retaining all old plugin request shapes.

### 1.1 Additive database migration

Add a new migration group after the existing browser-session and account-interval migrations. It is additive and idempotent.

| Object | Change | Constraint / migration behavior |
| --- | --- | --- |
| `browser_session_connection_aliases` | New alias table with legacy key `(source_type, room_name, account_name)` and `connection_id`. Keep `created_at`, `migrated_at`, `legacy_only`, and immutable source-name snapshots. | Primary key is the legacy triple; FK is canonical `connection_id`; an alias may point to one connection only. Existing legacy connection rows seed this table without deleting rows. |
| `browser_session_connection_leases_v2` | New lease table keyed by `connection_id`. Store device and expiry timestamps. | `connection_id` primary key ensures one active/current lease namespace. Old table remains read-compatible until cutover audit passes. |
| `browser_session_upload_attempts` | Add nullable `capture_id UUID`, `canonical_connection_id BIGINT`, and operation/audit fields needed to trace target selection. | Partial unique index on `(canonical_connection_id, capture_id, submission_key)` when all are non-null; old rows remain valid. |
| `live_data_sheets` and `schedule_entries` | Add no destructive schema; backfill only `account_id` from existing explicit confirmed relationships. | Ambiguous/missing rows stay null. Add write-path guards before depending on the new indexes for business correctness. |

Backfill order:

```text
existing connection with confirmed account_id
  -> canonical connection row (already present where safe)
  -> one alias for every legacy triple
  -> convert at most one unexpired old lease to v2
  -> record audit result

legacy row without confirmed account_id
  -> alias/row remains legacy_only
  -> no v2 targeting capability
```

If two valid old leases map to one canonical connection, do **not** choose a winner in SQL. Mark the connection `lease_conflict`, keep account-target disabled for it, and require operator resolution through the existing device ownership flow.

### 1.2 Repository and service cutover

Change only the ownership/lease resolution layer:

1. In `src/db/repositories/browser-session-container-repository.js`, add canonical lookup and alias lookup methods. Old-key **read**, **page-update**, **claim**, **renew**, and **upload** methods resolve an alias when possible.
2. In the browser-session service, make `resolveConnectionIdentity` return the canonical row and reject a request whose confirmed `accountId` disagrees with the alias (`CONNECTION_IDENTITY_CONFLICT`).
3. Add v2 lease reads/writes keyed by `connectionId`; old-key lease calls resolve alias before invoking them. The old lease table is read only after cutover, except the guarded backfill path.
4. Keep the existing device/container ownership checks exactly as they are, but run them against the canonical connection after alias resolution.
5. Treat old-key `delete`, `unbind`, and destructive `migrate` differently: an old-key request may remove only its own alias, never the canonical connection or its v2 lease. Removing the canonical connection requires an explicit canonical `connectionId` request and a server check that no aliases or active account use remain; otherwise return a conflict. Old clients that cannot express this are rejected with a migration-needed error.
6. Make `getAccountTargetContext` require the canonical lease. `legacy_only` connections return the legacy-compatible result and are not allowed to issue `account_target_v1` tokens.
7. Update diagnostics to display canonical connection and aliases so operators can distinguish “shared account” from an accidental duplicate.

### 1.3 Same-account interval enforcement

Implement one shared predicate/lock strategy, called from all three existing write paths:

```text
schedule create/update
actual info save/update
actual continuation create
          |
          v
resolve confirmed accountId + normalize absolute interval
          |
          v
lock/query all potentially intersecting rows for that account
          |
          +-- no intersection -> write
          +-- intersection -> 409 ACCOUNT_INTERVAL_OVERLAP with conflicting sheet/entry identity
```

- The interval is half-open `[start, end)`, normalised to an absolute business-date-aware time line; cross-midnight end times are next day.
- The transaction locks account-scoped candidate rows before validating. Two concurrent writes cannot both pass.
- Existing room-level topology and continuation metrics remain untouched except that their partition/identity calculation takes resolved `accountId` rather than a display account name when available.
- An old row without `accountId` may remain readable but cannot receive account-target automatic upload until mapped. Its edit UI must return a clear “确认账号后可使用账号级上传” validation error rather than silently using its name.

### Gate 1 — required evidence

- Fresh empty database migration test and an upgrade fixture test both complete.
- Alias seed preserves all legacy lookup results and stable `connectionId` values.
- Two legacy aliases for one confirmed account obtain one v2 lease; a second device receives the existing lease-conflict error.
- Legacy-only connection can still use the old path but receives no account-target token.
- Cross-room and cross-midnight same-account conflicts are rejected from each of the three write paths, including a concurrent-write test.

### Wave 1 local execution record — 2026-09-01

- Delivered the additive `account_target_connections` migration group: legacy aliases, `connection_id` v2 leases, capture/audit columns, and an explicit reviewed-cutover mapping table. No existing row is deleted and expired old leases are not projected to v2.
- Delivered alias-aware connection resolution. Legacy read/page/renew/upload calls resolve to the canonical connection; legacy destructive calls require rebind and cannot delete, migrate, or unbind the canonical account connection by name.
- Added `npm run verify:account-target-upgrade:local`, which replays the upgrade twice from legacy rows, proves alias/v2 lease idempotence, and proves concurrent overlapping same-account schedule writes serialize and reject the second write with `ACCOUNT_INTERVAL_OVERLAP`.
- The database date guard now normalizes PostgreSQL `DATE` values to the Shanghai business date before interval comparison, so committed `schedule_date` rows participate in the same cross-room/cross-midnight protection as API payloads.
- A cutover mapping runner exists with **dry-run by default**; `--apply` is deliberately not run in this implementation stage. Production migrations, mapping-row creation, rollout enablement, extension distribution, and deployment remain unperformed.

## Wave 2 — Persistent Capture Lifecycle and Server Interfaces

**Purpose:** give zero/multi-candidate captures a recoverable server-side life cycle without weakening the current token/revision validation.

### 2.1 Persistence shape

Reuse `sheet_input_versions` as the immutable raw payload/evidence ledger. Add a narrowly scoped `plugin_capture_contexts` table to avoid treating mutable JSON as the authority for routing state. A capture has exactly one root input; it is created before candidate resolution and is later adopted, never recreated during upload.

| Field | Meaning |
| --- | --- |
| `capture_id UUID` | Plugin-created UUID. Unique with `connection_id`; required before target resolution. |
| `connection_id`, `account_id`, `installation_id`, `device_id` | Server-resolved identity captured once and never accepted from a later manual request. |
| `captured_at`, `received_at`, `payload_hash`, `root_input_version_id` | Time/evidence link. Raw payload and evidence remain in `sheet_input_versions`. |
| `state` | `captured`, `resolving`, `auto_targeted`, `manual_pending`, `uploading`, `uploaded`, `failed`, or `expired`. |
| `selected_sheet_id`, `selected_revision`, `match_basis` | Target snapshot after auto/manual selection. |
| `manual_override`, `operator_device_id`, `reason_code`, `reason_note`, `selected_at` | Immutable manual-selection audit. `operator_device_id` is the trusted original browser-session device until real user authentication is introduced. |

Constraints:

- unique `(connection_id, capture_id)`;
- `root_input_version_id` points to a root `sheet_input_versions` row with `sheet_type='live'` and no owner at creation;
- a state transition is compare-and-set and records an audit event; retrying the same capture/operation returns its existing state;
- root creation is unique by `(connection_id, capture_id)`. It stores the one raw envelope in `sheet_input_versions`; later submit/adopt must reference that root rather than call root persistence again;
- the server, not the plugin, sets connection, account, state, selection and revision.

This keeps raw payload in one existing ledger while giving manual recovery a compact, queryable and auditable state record.

### 2.2 API contract

All APIs are under `/api/live-data-sheets/plugin-targets` and require the existing authenticated browser-session context.

| Endpoint | Request | Success | Required rejection behavior |
| --- | --- | --- | --- |
| `POST /resolve` (expanded) | `captureId`, `capturedAt`, complete capture envelope/evidence and existing `captureContext` | Persist-or-reuse the **single root input**, return `auto_targeted` with target/operation, `manual_required` with candidates, or `legacy_fallback`. | Invalid UUID/identity; stale snapshot; `capturedAt` more than 1 minute in the future; mismatched capture retry; no canonical lease. |
| `POST /manual-candidates` | `captureId` plus the original browser-session device authorisation | Reads the server capture only and returns revalidated current/previous-business-day eligible data sheets with a short-lived token per candidate. | No client room/account/time filters; no matching authorised device; expired capture. |
| `POST /manual-select` | `captureId`, `sheetId`, `reasonCode`, optional bounded `reasonNote`, plus the original browser-session device authorisation | Atomically records that device’s override and returns one operation token. | No trusted original device; sheet not in the immediately revalidated server set; revision changed; account interval conflict. |
| Existing `POST /input-submissions` (capture-aware) | Existing operation token/submission key and server-issued capture linkage; payload is checked against the pre-persisted root hash rather than persisted as another root | Adopts the existing root into at most one target assignment/metric version; updates capture and upload attempt to `uploaded` or review-needed outcome. | Token/account/connection/capture mismatch; stale revision; different payload; completed/protected data sheet. |
| Existing `POST /smoke` | Existing context/token plus server capture linkage | Marks device smoke only after a successful eligible upload. | Must never mark smoke from resolve alone or manual selection alone. |

The server returns stable error codes for the plugin UI: `PLUGIN_CAPTURE_INVALID`, `PLUGIN_CAPTURE_STALE`, `PLUGIN_TARGET_MANUAL_REQUIRED`, `PLUGIN_TARGET_STALE`, `CONNECTION_IDENTITY_CONFLICT`, `CONNECTION_CANONICAL_DELETE_BLOCKED`, `ACCOUNT_INTERVAL_OVERLAP`, and the existing version/input review codes. Text can improve; codes remain the integration contract.

### 2.3 Target resolution algorithm

```text
resolve(captureId, capturedAt, captureContext)
  -> authenticate installation/device
  -> resolve legacy alias or canonical connection
  -> assert canonical owner + v2 lease + rollout/capability condition
  -> persist/reuse immutable capture context and raw input root
  -> reject unsafe timestamp
  -> query eligible live_data_sheets for same accountId
     within [Shanghai business day-1, business day]
     and absolute [start, end) contains capturedAt
  -> 1 candidate: persist target snapshot; sign operation token
  -> 0/N candidates: persist manual_pending; do not guess
```

Candidate ordering is deterministic: absolute start, segment number, then sheet ID. `actual_interval_confirmed_at` selects `actual_confirmed` basis; otherwise `schedule_projection` is display-only matching evidence. An explicitly selected zero-candidate manual override may be permitted only when the server’s restricted manual query returns the sheet and records a reason; it still cannot choose a data sheet with an overlapping same-account effective interval.

### 2.4 Submission/idempotency boundary

- `captureId + selectedSheetId` creates or reuses exactly one server `submissionKey` for that capture operation.
- `/resolve` performs the one root-input creation. `input-submissions` verifies the submitted payload hash against that root and invokes the existing assignment/adoption path; it must not call `persistRootCandidate()` again for the same `captureId`.
- Repeated requests with the same capture/key/payload are idempotent. Same key with a different payload becomes a review candidate and never overwrites the original raw capture.
- Revision/token checks execute immediately before ownership assignment/adoption inside the existing data-sheet lifecycle transaction.
- A stale revision, removal from candidate scope, or token expiry changes the capture to `manual_pending`/`expired`; it never silently resolves to a different data sheet.

### Gate 2 — required evidence

- Unit and route tests cover 0/1/N candidates, same-account cross-room candidates, cross-midnight range, confirmed actual basis, and future/stale timestamps.
- Manual candidates are derived solely from persisted server context; tampered client `roomId`, `accountId`, `capturedAt` and `sheetId` are rejected.
- Manual select writes operator/reason/audit and cannot bypass overlap, revision or device/lease checks.
- Duplicate resolve/upload/submit calls are idempotent; a different payload with the same operation does not overwrite the original.
- Raw capture remains retrievable after `manual_pending`, `failed`, and `expired` outcomes.

### Wave 2 execution record — 2026-09-01

- Added additive `plugin_capture_contexts` and `plugin_capture_events` migrations. The capture context records server-resolved connection/account/device identity, exactly one root `sheet_input_versions` reference, target snapshot, lifecycle state, and manual-selection audit. Raw metrics/evidence remain in the existing input-version ledger.
- Expanded the account-target service and live-data-sheet routes with persisted `resolve`, `manual-candidates`, and `manual-select` flows. Manual recovery reloads the trusted server capture and revalidates candidates; it never routes from client-provided room/account/time values.
- Capture-aware submission verifies the stored root hash, creates only the target child input, and changes the capture to `uploaded` only after the normal input-adoption result is accepted. `smoke` rejects every state before `uploaded`.
- Local evidence: focused lifecycle/route/adoption tests passed; `npm run verify:account-target-upgrade:local` passed against a temporary local PostgreSQL container; `npm test` passed, including the dashboard production build. The existing chunk-size warning remains non-blocking and unrelated.
- No production migration, cutover mapping apply, deploy, plugin package distribution, or rollout enablement was performed. `account_target_v1` remains disabled.

## Wave 3 — Plugin, Browser-session UI, and Legacy Compatibility

**Purpose:** change the operator experience from room-first links to account-first links only after server contracts are protected.

### 3.1 Browser-session management UI

1. Render one connection row per `sourceType + accountId`: for example, `抖音罗盘 · 小小号`.
2. Show read-only secondary text `可用于：吹风机直播间、水泵直播间` from the room-available-account relation.
3. Keep legacy aliases visible only in diagnostics/migration state; they are never user-selectable duplicate connections.
4. Existing old deep links and old room-key edit calls remain valid through the alias resolver. A legacy-only record clearly displays “待确认账号，暂不能使用账号级自动上传”.

### 3.2 Plugin UX and behavior

1. The setup flow chooses/rebinds the account connection; it never asks the operator to create a second room link.
2. At capture time the plugin creates a UUID `captureId`, persists it in Chrome storage with local retry metadata, and calls expanded `/resolve` with an evidence envelope before any final upload action.
3. Unique candidate: show one persistent target line — `直播间 · 主播 · 绝对时段 · 数据单 #id · 匹配依据` — then submit through the issued operation.
4. Zero/multiple candidates: show `采集已保留，尚未上传` and the exact next action. The plugin invokes `/manual-candidates`, then lets the authorised workbench operator select a data sheet. It does not render a free room selector or invent a target.
5. Result panel always retains capture ID, target data sheet, room, time, status, retry/expiry reason, and last successful upload timestamp. Do not rely on a transient toast.
6. Only an explicit server `legacy_fallback`, or a startup capability check that positively establishes an old server, may use the existing schedule-based upload flow. A network error (including `TypeError`) never falls back: retain/retry the same `captureId`, because the server may already have persisted it. Explicit new-contract business errors remain visible and never fall back silently.

### 3.3 Version and capability policy

- Old plugins stay on old compatible requests. No remote feature flag forces them into account targeting.
- New extension advertises `account_target_v1` only after the new capture state/endpoint contract is implemented.
- `account_target_v1` remains disabled unless exactly the two authorised devices are capability-reporting, account-rebound, and have completed smoke uploads.
- Package a new browser-session-agent build only after Gate 3 passes; package manifest/version and SHA-256 are recorded with the release evidence.

### Gate 3 — required evidence

- Plugin contract tests prove account-only binding, generated/persisted `captureId`, fallback behavior, 0/1/N displays, and target-state recovery after extension restart.
- Browser-session frontend tests prove no duplicated connection entry for two rooms sharing an account, while both rooms remain selectable in scheduling.
- Legacy compatibility tests call legacy lookup, page update, claim, renew, migrate and upload shapes through aliases and reach the canonical lease/context. Old-key delete/unbind tests prove that only the requested alias is removed or the request is safely rejected; a shared canonical connection and its lease remain intact.
- Full project test suite, dashboard build, extension package test, and targeted UI smoke all pass from a clean install.

### Wave 3 local execution record — 2026-09-01

- The browser-session management page now renders the connection identity as `账号 / 可用直播间`: one canonical connection is operated by `connectionId`, while `availableRoomNames` is only a read-only scheduling scope. Legacy identity fields remain in compatibility calls.
- The plugin now chooses executor and data sheets by canonical `accountId` whenever present. A single account therefore sees all its eligible room data sheets for server-side time resolution, while a legacy connection without `accountId` retains the old room/name filter.
- Each Compass submission creates and persists one `captureId` plus the full evidence envelope before `/plugin-targets/resolve`. A network failure keeps that exact envelope as `retry_pending`; a later retry validates the same account/connection identity and resolves a fresh server target/token. Only explicit HTTP `404` legacy capability fallback enters the old submission flow.
- The manual data-sheet list includes each candidate's room, so a shared account never hides which room a sheet belongs to. The result/status text retains the capture ID rather than treating a toast as evidence.
- Local evidence: syntax checks passed; focused plugin, account-target, browser-session, frontend-contract tests passed (78 tests); `npm run verify:frontend-design:smoke` built the demo bundle and completed the smoke run; `npm test` rebuilt the dashboard and completed the full suite. The existing Vite chunk-size warning remains non-blocking and unrelated.
- No production migration, cutover mapping apply, deployment, browser-session-agent package distribution, capability enablement, or two-machine gray acceptance was performed. `account_target_v1` remains disabled.

## Wave 4 — Staged Operational Acceptance

**Purpose:** enable only after proving the two authorised computers work against the deployed API without cross-room misrouting.

1. Deploy backend/database with rollout disabled. Verify migrations, health, release manifest/current version, and public API response before browser changes.
2. On computer A, update extension, rebind one shared account, confirm a unique-candidate upload. Record connection ID, capture ID, target sheet ID, revision, upload attempt ID, and smoke result.
3. On computer B, repeat with a different account or a safely scheduled non-overlapping interval. Confirm it cannot take A’s active canonical lease.
4. Exercise one controlled manual-pending capture (0 or N candidate): confirm raw capture retention, workbench manual select audit, exact selected data sheet, and no duplicate metric version on retry.
5. Enable `account_target_v1` only with an explicit separate approval after all evidence above is attached. Watch first business day for failed/expired/manual-pending capture counts and any `CONNECTION_IDENTITY_CONFLICT` or `ACCOUNT_INTERVAL_OVERLAP` event.

### Gate 4 — release acceptance criteria

- Both authorised machines report the intended extension version/capability and the exact bound canonical account connection.
- At least one unique auto target and one manual recovery route have end-to-end evidence.
- No legacy endpoint regression, no duplicate canonical leases, no cross-room target mismatch, and no unaccounted capture remains from the smoke window.
- Rollout remains immediately disableable without data loss; enablement itself is a separately recorded operational decision.

## Failure Modes and Explicit Handling

| Failure | Handling | Data safety result |
| --- | --- | --- |
| Alias maps to account that differs from request | `CONNECTION_IDENTITY_CONFLICT`; require rebind/confirmation. | No duplicate connection or target. |
| Two old leases collapse to one account connection | Mark `lease_conflict`; hold affected connection in legacy-only state. | No silent device takeover. |
| Zero/multiple candidates | Persist `manual_pending`; server-only candidate query. | Raw capture remains available, no guessed room. |
| Token/revision/candidate becomes stale | `PLUGIN_TARGET_STALE`; transition to manual/expired, do not re-target automatically. | No cross-sheet write. |
| Client alters account/room/captured time | Server ignores/display-only fields and validates persisted capture context. | No client-side routing bypass. |
| Plugin/network retries | Stable capture/operation/submission identity and atomic idempotency. | At most one adopted input. |
| Data sheet completed/protected | Existing versioned input flow yields review/protected response; capture remains traceable. | No destructive overwrite. |
| Same account scheduled in two rooms concurrently | Transactional `ACCOUNT_INTERVAL_OVERLAP`. | No ambiguous automatic target. |
| Old plugin/new backend or new plugin/old backend | Alias-resolved legacy compatibility only after explicit server `legacy_fallback` or startup capability proof of an old server. Network errors, including `TypeError`, retain and retry the same `captureId`. | Existing uploads continue until gated enablement without a duplicate old-path submit. |

## Test Execution Plan

The detailed test matrix is in [`2026-09-01-账号唯一连接与数据单路由-eng-test-plan.md`](./2026-09-01-账号唯一连接与数据单路由-eng-test-plan.md). The required automated commands per implementation wave are:

```powershell
npm run build:dashboard
node --test test/browser-session-connection-identity.test.js test/browser-session-device-lease.test.js test/browser-session-container-repository.test.js test/browser-session-container-service.test.js
node --test test/plugin-account-target.test.js test/plugin-account-target-service.test.js test/live-data-sheet-service.test.js test/live-data-sheets-route.test.js test/live-data-sheet-repository.test.js
node --test test/browser-session-agent.test.js test/browser-session-agent-package.test.js test/live-dashboard-plugin-contract.test.js test/background-module-contract.test.js
npm test
npm run package:browser-session-agent
```

PostgreSQL migration/invariant checks must run against a disposable upgrade fixture before any staging database and must include the generated migration-audit report. A passing Node mock test is not a substitute for this gate.

## Implementation Task Dependency Graph

```text
T0 audit script + fixtures
   |
   +--> T1 migrations/alias/v2 lease ----> T2 canonical repository/service ----+
   |                                                                  |        |
   |                                                                  +--> T3 interval guard
   |                                                                           |
   +--> T4 capture persistence/API ------------------------------------------+
                                                                              |
                                                  T5 plugin + connection UI --+
                                                                              |
                                                  T6 regression/package ------> T7 two-machine acceptance
```

The task JSONL is committed beside this plan as [`2026-09-01-账号唯一连接与数据单路由-eng-review-tasks.jsonl`](./2026-09-01-账号唯一连接与数据单路由-eng-review-tasks.jsonl). It is deliberately repository-local because the current writable scope cannot create the conventional home-directory gstack artifact.

## External Engineering Review Report

Independent read-only review found the plan is not yet safe to implement. The following findings are recorded here as **unadopted** recommendations; they must be explicitly confirmed before this plan is revised or implementation starts.

| Priority | Finding | Required plan correction |
| --- | --- | --- |
| P0 | Network `TypeError` may happen after the server has persisted a capture. Falling back to the old upload then risks a second input and can bypass target safety. | **Incorporated:** only explicit server `legacy_fallback` or startup capability negotiation may enter the old flow. Network errors retain/retry the same `captureId`. |
| P0 | Current manual endpoints do not have a trusted human `operatorId`; request-body actor fields are not an audit identity. | **Incorporated:** manual candidate/select validates the original authorised browser-session device and audits `operator_device_id` until real operator authentication exists. |
| P0 | Persisting a raw root input at `/resolve` and then calling existing `/input-submissions` can create two root inputs for one capture. | **Incorporated:** `captureId` creates exactly one root input; submission verifies its hash and adopts that root, creating only assignment/version records. |
| P0 | A legacy room-key `delete`/`unbind` currently resolves then deletes the connection. With aliases this could remove a canonical account used by another room. | **Incorporated:** legacy destructive calls are alias-only or rejected; canonical deletion needs explicit `connectionId` plus no remaining aliases/uses. |

Review also identified non-blocking follow-up tests: manual zero-candidate selection must use a separately defined same-account current/previous-day set (otherwise zero remains unselectable); the existing `account-interval-repository` already provides advisory-lock protection and `LIVE_ACCOUNT_OVERLAP`, so Wave 1 must verify/unify it rather than reimplement it; and legacy page-update/migrate/reservation/destructive routes need explicit alias contract tests.

**Review verdict: P0 corrections incorporated and independently rechecked.** The next authorised action is implementation of **Wave 0 only**; it is read-only audit work and creates no production data mutation.
