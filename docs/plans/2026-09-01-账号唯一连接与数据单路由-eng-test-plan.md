# Test Plan: 账号唯一连接与数据单路由

Status: APPROVED FOR IMPLEMENTATION
Date: 2026-09-01
Companion: [`2026-09-01-账号唯一连接与数据单路由-eng-implementation-plan.md`](./2026-09-01-账号唯一连接与数据单路由-eng-implementation-plan.md)

## Test Fixture Principles

- Use fixed `accountId`, room IDs and absolute Asia/Shanghai time values. Tests must never infer account identity from display text.
- Cover upgrade migrations from a fixture containing legacy room-key connections, active leases, account-less rows, cross-room aliases, and cross-midnight sessions.
- Verify data ownership by IDs (`connectionId`, `accountId`, `sheetId`, `captureId`, revision), not only rendered labels.
- Every negative test asserts stable HTTP/domain error code and verifies no write to data sheet, metric version or wrong upload attempt.

## Gate Matrix

| Gate | Scenario | Expected proof |
| --- | --- | --- |
| G0 | Inventory finds one confirmed and one legacy-only connection. | JSON report separates `canonical_ready` and `legacy_only`; verify mode fails on ambiguity. |
| G0 | Two old room aliases have different non-expired leases but one account. | Audit reports `lease_conflict`; rollout eligibility excludes that connection. |
| G0 | Cross-room, cross-midnight actual sheets share account and overlap. | Report emits exact IDs and absolute overlap window. |
| G1 | Upgrade migration runs twice. | Idempotent schema/seed; aliases stable; no old row deleted. |
| G1 | Old-key lookup/claim/renew/upload follows alias. | Canonical `connectionId` and v2 lease are used; old response fields remain compatible. |
| G1 | Alias/account mismatch. | `CONNECTION_IDENTITY_CONFLICT`, no second canonical row/lease. |
| G1 | Same account, two aliases, two devices. | First v2 lease succeeds; second is rejected until expiry/authorised transfer. |
| G1 | Schedule create and update collide across rooms. | Transaction rolls back, `ACCOUNT_INTERVAL_OVERLAP`, conflict identity returned. |
| G1 | Actual-save and continuation creation collide across rooms/cross midnight. | Same error and no partial segment/context mutation. |
| G1 | Concurrent conflicting writes. | Only one commits; the other observes overlap/revision conflict. |
| G2 | One candidate with schedule-projection basis. | Auto target token binds account/connection/capture/sheet/revision/basis. |
| G2 | One candidate with confirmed actual basis. | `matchBasis=actual_confirmed`; correct absolute window selected. |
| G2 | Candidate boundary time equals start/end. | Start is included; end is excluded. |
| G2 | 0 candidates and N candidates. | Capture/root input persists; `manual_required`; no target is chosen. |
| G2 | Cross-midnight candidate on prior/current business day. | Exact absolute interval resolves correctly. |
| G2 | `capturedAt` older than freshness policy or >1 minute future. | Rejected/expired, no operation token, capture audit present. |
| G2 | Client tampers account, room, time, connection or sheet in manual request. | Server uses persisted capture; mismatches rejected and no data-sheet mutation. |
| G2 | Manual select with original authorised device + reason. | `operator_device_id` is server-resolved and audited; issued target is in revalidated set. |
| G2 | Manual select without original device authorisation/reason or with stale revision. | Rejected; status remains manual/expired and target not changed. |
| G2 | Manual selection tries overlapping same-account sheet. | `ACCOUNT_INTERVAL_OVERLAP`; no override bypass. |
| G2 | Same capture/operation retried. | One adopted input/metric version, idempotent response. |
| G2 | Same key with different payload. | Original retained; second becomes review/pending, never overwrite. |
| G2 | Resolve then submit for one capture. | Exactly one root `sheet_input_versions` record; submit creates assignment/adoption only. |
| G3 | Network error after resolve may have reached server. | Retains/retries the same `captureId`; never sends an old-path upload. |
| G3 | Old plugin hits unavailable new endpoint. | Only explicit `legacy_fallback` or positively established old-server capability triggers fallback; domain and network errors remain visible/retryable. |
| G3 | New extension creates capture then restarts. | Chrome storage recovers capture/status/target; no second capture key. |
| G3 | Shared account used in two rooms. | One connection UI entry, two readable available-room labels, two independently classified data sheets. |
| G3 | Old-key destructive action targets one of two aliases. | Delete/unbind removes only that alias or is rejected; canonical connection/lease and the other alias stay intact. |
| G3 | Plugin manual state/result presentation. | Shows capture ID, target sheet/room/time/basis and a durable retry/error state. |
| G3 | Package smoke. | `npm run package:browser-session-agent` creates expected manifest/version and package contract test passes. |
| G4 | Device A/B rebind and upload. | Exact two device IDs, capability, rebind and successful smoke records exist. |
| G4 | Device B tries active A lease. | Cannot silently seize canonical connection. |
| G4 | Controlled manual recovery. | Persisted capture -> operator audit -> exact data sheet -> one input version. |
| G4 | Disable rollout after capture. | Existing capture/audit survives; legacy path still works; no data deletion. |

## Automated Suite Ownership

| Test layer | Existing test locations to extend | New focused test file when needed |
| --- | --- | --- |
| Domain targeting | `test/plugin-account-target.test.js` | `test/plugin-capture-lifecycle.test.js` |
| Target service/routes | `test/plugin-account-target-service.test.js`, `test/live-data-sheets-route.test.js` | `test/plugin-target-manual-route.test.js` |
| Connection identity/lease | `test/browser-session-connection-identity.test.js`, `test/browser-session-device-lease.test.js`, `test/browser-session-container-{repository,service,route}.test.js` | `test/browser-session-alias-lease.test.js` |
| Database upgrade / SQL constraints | `test/migration-groups.test.js`, `test/browser-session-migration-syntax.test.js` | `scripts/verify-account-target-upgrade.js` run via PostgreSQL gate |
| Actual data-sheet writes | `test/live-data-sheet-service.test.js`, `test/live-data-sheet-repository.test.js` | `test/account-interval-write-guard.test.js` |
| Scheduling writes | `test/schedule-service.test.js`, `test/schedule-atomic-service.test.js` | extend existing fixtures only |
| Extension and UI contracts | `test/browser-session-agent.test.js`, `test/live-dashboard-plugin-contract.test.js`, `test/background-module-contract.test.js`, `test/browser-sessions-frontend-contract.test.js` | `test/account-target-plugin-recovery.test.js` |

## Mandatory Command Gates

```powershell
# Fast scoped checks during each task
npm run build:dashboard
node --test test/browser-session-connection-identity.test.js test/browser-session-device-lease.test.js test/browser-session-container-repository.test.js test/browser-session-container-service.test.js
node --test test/plugin-account-target.test.js test/plugin-account-target-service.test.js test/live-data-sheet-service.test.js test/live-data-sheets-route.test.js test/live-data-sheet-repository.test.js

# Database upgrade and interval integrity (new script added in Wave 0/1)
npm run verify:postgres:local -- scripts/verify-account-target-upgrade.js

# Plugin/packaging before a release candidate
node --test test/browser-session-agent.test.js test/browser-session-agent-package.test.js test/live-dashboard-plugin-contract.test.js test/background-module-contract.test.js test/browser-sessions-frontend-contract.test.js
npm run package:browser-session-agent

# Full regression gate
npm test
```

## Non-automated Acceptance Evidence

For each Wave 4 action, record the exact release version, migration run identifier, device ID, extension version, account ID, canonical connection ID, capture ID, selected data-sheet ID, target revision, upload attempt ID, timestamp, request status, and screenshot/console result. A “package generated” or “deployment started” message is not acceptance evidence.
