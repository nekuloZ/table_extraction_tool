const fs = require("node:fs");
const path = require("node:path");
const { Pool } = require("pg");

if (!process.env.DATABASE_URL) {
  require("dotenv").config({ path: path.join(process.cwd(), ".env") });
}

const { effectiveAccountIntervals } = require(
  path.join(process.cwd(), "src/domain/effective-account-interval")
);

const ACCOUNT_TARGET_EFFECTIVE_FROM = "2026-09-01";

function text(value) {
  return String(value ?? "").trim();
}

function positiveInteger(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function asIso(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function readOptions(argv = process.argv.slice(2)) {
  const optionValue = (name) => {
    const index = argv.indexOf(name);
    return index >= 0 ? text(argv[index + 1]) : "";
  };
  const output = optionValue("--output");
  if (argv.includes("--output") && !output) {
    throw new Error("--output 必须提供 JSON 输出路径");
  }
  return {
    verify: argv.includes("--verify"),
    summary: argv.includes("--summary"),
    output,
  };
}

function connectionKey(row) {
  return [text(row.source_type), positiveInteger(row.account_id)].join(":");
}

function legacyKey(row) {
  return [text(row.source_type), text(row.room_name), text(row.account_name)].join("|");
}

function activeLease(row, now) {
  const expiresAt = row.lease_expires_at;
  return Boolean(expiresAt && new Date(expiresAt).getTime() > now.getTime());
}

function normalizedAccountName(value) {
  return text(value).toLocaleLowerCase("zh-Hans-CN");
}

function listAccountIdentityCandidates({
  futureUnresolvedSchedules = [],
  activeUnresolvedSheets = [],
  liveAccounts = [],
  roomAccounts = [],
} = {}) {
  const referencesByRoomAndName = new Map();
  const addReference = ({ source, roomId, roomName, accountName, recordId = null }) => {
    const normalizedName = normalizedAccountName(accountName);
    if (!normalizedName) return;
    const normalizedRoomId = positiveInteger(roomId);
    const key = `${normalizedRoomId || "unscoped"}:${normalizedName}`;
    const references = referencesByRoomAndName.get(key) || {
      roomId: normalizedRoomId,
      roomName: text(roomName) || null,
      normalizedName,
      displayName: text(accountName),
      references: [],
    };
    references.references.push({
      source,
      recordId: positiveInteger(recordId),
    });
    referencesByRoomAndName.set(key, references);
  };

  for (const schedule of futureUnresolvedSchedules) {
    addReference({
      source: "future_schedule",
      roomId: schedule.room_id,
      roomName: schedule.room_name,
      accountName: schedule.account_name,
      recordId: schedule.id,
    });
  }
  for (const sheet of activeUnresolvedSheets) {
    addReference({
      source: "active_sheet",
      roomId: sheet.room_id,
      roomName: sheet.room_name,
      accountName: sheet.account_name,
      recordId: sheet.id,
    });
  }

  const confirmedByName = new Map();
  for (const account of liveAccounts) {
    if (text(account.status) !== "confirmed" || account.merged_into_account_id) continue;
    const normalizedName = normalizedAccountName(account.normalized_name || account.display_name);
    if (!normalizedName) continue;
    const matches = confirmedByName.get(normalizedName) || [];
    matches.push({
      accountId: positiveInteger(account.id),
      displayName: text(account.display_name),
      sourceRoomId: positiveInteger(account.source_room_id),
    });
    confirmedByName.set(normalizedName, matches);
  }

  const confirmedByRoom = new Map();
  for (const account of roomAccounts) {
    if (text(account.status) !== "confirmed" || account.merged_into_account_id) continue;
    const roomId = positiveInteger(account.room_id);
    const accountId = positiveInteger(account.account_id ?? account.id);
    const normalizedName = normalizedAccountName(account.normalized_name || account.display_name);
    if (!roomId || !accountId || !normalizedName) continue;
    const matches = confirmedByRoom.get(roomId) || [];
    matches.push({
      accountId,
      displayName: text(account.display_name),
      normalizedName,
      sourceRoomId: positiveInteger(account.source_room_id),
    });
    confirmedByRoom.set(roomId, matches);
  }

  return [...referencesByRoomAndName.values()]
    .map((entry) => {
      const scopedAccounts = confirmedByRoom.get(entry.roomId) || [];
      const exactRoomMatches = scopedAccounts.filter(
        (account) => account.normalizedName === entry.normalizedName
      );
      const suffixRoomMatches = scopedAccounts.filter(
        (account) => account.normalizedName.endsWith(entry.normalizedName)
      );
      const shortestSuffixLength = Math.min(
        ...suffixRoomMatches.map((account) => account.normalizedName.length)
      );
      const nearestSuffixMatches = suffixRoomMatches.filter(
        (account) => account.normalizedName.length === shortestSuffixLength
      );
      const globalExactMatches = (confirmedByName.get(entry.normalizedName) || [])
        .filter((account) => account.accountId);
      const matches = exactRoomMatches.length
        ? exactRoomMatches
        : nearestSuffixMatches.length
          ? nearestSuffixMatches
          : entry.roomId
            ? []
            : globalExactMatches;
      const matchBasis = exactRoomMatches.length
        ? "room_exact_name"
        : nearestSuffixMatches.length
          ? "room_display_name_nearest_suffix"
          : "global_exact_name";
      const confirmedAccounts = matches
        .map((account) => ({
          accountId: account.accountId,
          displayName: account.displayName,
          sourceRoomId: account.sourceRoomId,
          matchBasis,
        }))
        .sort((left, right) => left.accountId - right.accountId);
      return {
        ...entry,
        references: entry.references.sort(
          (left, right) => left.source.localeCompare(right.source) || (left.recordId || 0) - (right.recordId || 0)
        ),
        confirmedAccounts,
        resolution:
          confirmedAccounts.length === 1
            ? entry.roomId
              ? matchBasis === "room_display_name_nearest_suffix"
                ? "unique_room_nearest_suffix_candidate"
                : "unique_room_account_candidate"
              : "unique_global_name_candidate"
            : confirmedAccounts.length === 0
              ? entry.roomId
                ? "missing_room_account_candidate"
                : "missing_confirmed_account"
              : "ambiguous_room_account_candidates",
      };
    })
    .sort(
      (left, right) =>
        (left.roomId || 0) - (right.roomId || 0) || left.normalizedName.localeCompare(right.normalizedName)
    );
}

function latestInstallationPerDevice(installations = []) {
  const latest = new Map();
  for (const installation of installations) {
    const key = text(installation.device_id) || `unbound:${text(installation.installation_id)}`;
    const current = latest.get(key);
    const currentTime = new Date(current?.last_seen_at || 0).getTime();
    const candidateTime = new Date(installation.last_seen_at || 0).getTime();
    if (!current || candidateTime > currentTime) latest.set(key, installation);
  }
  return [...latest.values()].sort(
    (left, right) => new Date(right.last_seen_at || 0).getTime() - new Date(left.last_seen_at || 0).getTime()
  );
}

function listCanonicalIdentityConflicts(connections = []) {
  const groups = new Map();
  for (const connection of connections) {
    const accountId = positiveInteger(connection.account_id);
    if (!accountId) continue;
    const key = connectionKey(connection);
    const current = groups.get(key) || [];
    current.push(connection);
    groups.set(key, current);
  }
  return [...groups.entries()]
    .map(([key, rows]) => {
      const connectionIds = [...new Set(rows.map((row) => positiveInteger(row.connection_id)).filter(Boolean))];
      if (connectionIds.length <= 1) return null;
      return {
        key,
        sourceType: text(rows[0].source_type),
        accountId: positiveInteger(rows[0].account_id),
        connectionIds: connectionIds.sort((left, right) => left - right),
        legacyKeys: rows.map(legacyKey).sort(),
      };
    })
    .filter(Boolean);
}

function listActiveLeaseConflicts(connections = [], now = new Date()) {
  const groups = new Map();
  for (const connection of connections) {
    const accountId = positiveInteger(connection.account_id);
    if (!accountId || !activeLease(connection, now)) continue;
    const key = connectionKey(connection);
    const current = groups.get(key) || [];
    current.push(connection);
    groups.set(key, current);
  }
  return [...groups.entries()]
    .map(([key, rows]) => {
      const leaseScopes = rows.map((row) => ({
        legacyKey: legacyKey(row),
        connectionId: positiveInteger(row.connection_id),
        deviceId: text(row.lease_device_id) || null,
        deviceLabel: text(row.lease_device_label) || null,
        expiresAt: asIso(row.lease_expires_at),
      }));
      const uniqueLeases = new Set(
        leaseScopes.map((lease) => `${lease.legacyKey}:${lease.deviceId}:${lease.expiresAt}`)
      );
      return uniqueLeases.size <= 1
        ? null
        : {
          key,
          sourceType: text(rows[0].source_type),
          accountId: positiveInteger(rows[0].account_id),
          leases: leaseScopes.sort((left, right) => left.legacyKey.localeCompare(right.legacyKey)),
        };
    })
    .filter(Boolean);
}

function listAccountIntervalOverlaps({ scheduleEntries = [], actualSheets = [] } = {}) {
  const intervals = effectiveAccountIntervals({ scheduleEntries, actualSheets });
  const byAccount = new Map();
  for (const interval of intervals) {
    const rows = byAccount.get(interval.accountId) || [];
    rows.push(interval);
    byAccount.set(interval.accountId, rows);
  }
  const conflicts = [];
  for (const [accountId, rows] of byAccount.entries()) {
    const ordered = [...rows].sort(
      (left, right) => left.start - right.start || left.end - right.end || (left.id || 0) - (right.id || 0)
    );
    for (let leftIndex = 0; leftIndex < ordered.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < ordered.length; rightIndex += 1) {
        const left = ordered[leftIndex];
        const right = ordered[rightIndex];
        if (right.start >= left.end) break;
        if (left.start < right.end && left.end > right.start) {
          conflicts.push({ accountId, existing: left, proposed: right });
        }
      }
    }
  }
  return conflicts;
}

function serializeConnection(row, now) {
  return {
    legacyKey: legacyKey(row),
    sourceType: text(row.source_type),
    roomName: text(row.room_name),
    accountName: text(row.account_name),
    connectionId: positiveInteger(row.connection_id),
    accountId: positiveInteger(row.account_id),
    containerId: text(row.container_id) || null,
    ownerDeviceId: text(row.owner_device_id) || null,
    ownerDeviceLabel: text(row.owner_device_label) || null,
    reboundAt: asIso(row.rebound_at),
    accountTargetSmokeAt: asIso(row.account_target_smoke_at),
    updatedAt: asIso(row.updated_at),
    activeLease: activeLease(row, now)
      ? {
        deviceId: text(row.lease_device_id) || null,
        deviceLabel: text(row.lease_device_label) || null,
        expiresAt: asIso(row.lease_expires_at),
      }
      : null,
    migrationState: positiveInteger(row.account_id) ? "canonical_candidate" : "legacy_only",
  };
}

function buildReport({
  now = new Date(),
  connections = [],
  futureUnresolvedSchedules = [],
  activeUnresolvedSheets = [],
  liveAccounts = [],
  roomAccounts = [],
  scheduleEntries = [],
  actualSheets = [],
  installations = [],
  rollout = null,
} = {}) {
  const normalizedConnections = connections.map((row) => serializeConnection(row, now));
  const canonicalIdentityConflicts = listCanonicalIdentityConflicts(connections);
  const activeLeaseConflicts = listActiveLeaseConflicts(connections, now);
  const accountIntervalOverlaps = listAccountIntervalOverlaps({ scheduleEntries, actualSheets });
  const accountIdentityCandidates = listAccountIdentityCandidates({
    futureUnresolvedSchedules,
    activeUnresolvedSheets,
    liveAccounts,
    roomAccounts,
  });
  const legacyOnlyConnections = normalizedConnections.filter(
    (connection) => connection.migrationState === "legacy_only"
  );
  const currentInstallations = latestInstallationPerDevice(installations);
  const authorisedInstallations = currentInstallations.filter(
    (installation) => text(installation.device_status) === "authorized"
  );
  const accountTargetReadyInstallations = authorisedInstallations.filter((installation) => {
    const capabilities = Array.isArray(installation.capabilities) ? installation.capabilities : [];
    return capabilities.includes("account_target_v1");
  });

  return {
    generatedAt: now.toISOString(),
    readOnly: true,
    effectiveFromDate: ACCOUNT_TARGET_EFFECTIVE_FROM,
    rollout: rollout
      ? { enabled: Boolean(rollout.enabled), enabledAt: asIso(rollout.enabled_at) }
      : { enabled: false, enabledAt: null },
    connections: normalizedConnections.sort((left, right) => left.legacyKey.localeCompare(right.legacyKey)),
    legacyOnlyConnections,
    canonicalIdentityConflicts,
    activeLeaseConflicts,
    unresolvedActiveRecords: {
      futureSchedules: futureUnresolvedSchedules,
      activeSheets: activeUnresolvedSheets,
    },
    accountIdentityCandidates,
    accountIntervalOverlaps,
    installations: currentInstallations.map((installation) => ({
      installationId: text(installation.installation_id),
      deviceId: text(installation.device_id) || null,
      deviceLabel: text(installation.device_label) || null,
      deviceStatus: text(installation.device_status) || null,
      extensionVersion: text(installation.extension_version) || null,
      capabilities: Array.isArray(installation.capabilities) ? installation.capabilities : [],
      capabilitiesReportedAt: asIso(installation.capabilities_reported_at),
      lastSeenAt: asIso(installation.last_seen_at),
    })),
    summary: {
      connectionCount: normalizedConnections.length,
      canonicalCandidateCount: normalizedConnections.length - legacyOnlyConnections.length,
      legacyOnlyConnectionCount: legacyOnlyConnections.length,
      uniqueConfirmedIdentityCandidateCount: accountIdentityCandidates.filter(
        (candidate) =>
          candidate.resolution === "unique_room_account_candidate" ||
          candidate.resolution === "unique_room_nearest_suffix_candidate" ||
          candidate.resolution === "unique_global_name_candidate"
      ).length,
      missingConfirmedIdentityCount: accountIdentityCandidates.filter(
        (candidate) =>
          candidate.resolution === "missing_confirmed_account" ||
          candidate.resolution === "missing_room_account_candidate"
      ).length,
      ambiguousConfirmedIdentityCount: accountIdentityCandidates.filter(
        (candidate) => candidate.resolution === "ambiguous_room_account_candidates"
      ).length,
      canonicalIdentityConflictCount: canonicalIdentityConflicts.length,
      activeLeaseConflictCount: activeLeaseConflicts.length,
      unresolvedFutureScheduleCount: futureUnresolvedSchedules.length,
      unresolvedActiveSheetCount: activeUnresolvedSheets.length,
      accountIntervalOverlapCount: accountIntervalOverlaps.length,
      installationRecordCount: installations.length,
      currentInstallationCount: currentInstallations.length,
      authorisedDeviceCount: authorisedInstallations.length,
      accountTargetReadyDeviceCount: accountTargetReadyInstallations.length,
    },
  };
}

function verifyReport(report) {
  const failures = [];
  if (report.canonicalIdentityConflicts.length) {
    failures.push({ code: "CANONICAL_CONNECTION_CONFLICT", count: report.canonicalIdentityConflicts.length });
  }
  if (report.activeLeaseConflicts.length) {
    failures.push({ code: "CANONICAL_LEASE_CONFLICT", count: report.activeLeaseConflicts.length });
  }
  if (report.accountIntervalOverlaps.length) {
    failures.push({ code: "LIVE_ACCOUNT_OVERLAP", count: report.accountIntervalOverlaps.length });
  }
  return failures;
}

async function loadAuditData(pool) {
  const [connections, futureUnresolvedSchedules, activeUnresolvedSheets, liveAccounts, roomAccounts, scheduleEntries, actualSheets, installations, rollout] = await Promise.all([
    pool.query(`
      SELECT connection.*, room.slot_index AS room_id, lease.device_id AS lease_device_id,
             lease.expires_at AS lease_expires_at,
             owner.label AS owner_device_label,
             lease_device.label AS lease_device_label
      FROM browser_session_connections AS connection
      LEFT JOIN schedule_rooms AS room ON room.name = connection.room_name
      LEFT JOIN browser_session_connection_leases AS lease
        ON lease.source_type = connection.source_type
       AND lease.room_name = connection.room_name
       AND lease.account_name = connection.account_name
      LEFT JOIN browser_session_devices AS owner ON owner.id = connection.owner_device_id
      LEFT JOIN browser_session_devices AS lease_device ON lease_device.id = lease.device_id
      ORDER BY connection.source_type, connection.room_name, connection.account_name
    `),
    pool.query(`
      SELECT id, schedule_date, room_id, room_name, account_name, account_id,
             start_minute, end_minute
      FROM schedule_entries
      WHERE cancelled_at IS NULL
        AND schedule_date >= $1::date
        AND account_id IS NULL
      ORDER BY schedule_date, room_id, start_minute, id
    `, [ACCOUNT_TARGET_EFFECTIVE_FROM]),
    pool.query(`
      SELECT id, business_date, room_id, room_name, account_name, account_id,
             start_minute, end_minute, segment_no, schedule_entry_id, status,
             actual_interval_confirmed_at
      FROM live_data_sheets
      WHERE business_date >= $1::date
        AND status NOT IN ('completed', 'not_started')
        AND account_id IS NULL
      ORDER BY business_date, room_id, start_minute, id
    `, [ACCOUNT_TARGET_EFFECTIVE_FROM]),
    pool.query(`
      SELECT id, display_name, normalized_name, status, source_room_id,
             merged_into_account_id
      FROM live_accounts
      ORDER BY normalized_name, id
    `),
    pool.query(`
      SELECT room_account.room_id, account.id AS account_id, account.display_name,
             account.normalized_name, account.status, account.source_room_id,
             account.merged_into_account_id
      FROM schedule_room_accounts AS room_account
      JOIN live_accounts AS account ON account.id = room_account.account_id
      ORDER BY room_account.room_id, room_account.sort_order, account.id
    `),
    pool.query(`
      SELECT id, schedule_date AS business_date, room_id, room_name, account_name,
             account_id, start_minute, end_minute, cancelled_at
      FROM schedule_entries
      WHERE cancelled_at IS NULL
        AND schedule_date >= $1::date
        AND account_id IS NOT NULL
      ORDER BY schedule_date, id
    `, [ACCOUNT_TARGET_EFFECTIVE_FROM]),
    pool.query(`
      SELECT id, business_date, room_id, room_name, account_name, account_id,
             start_minute, end_minute, segment_no, schedule_entry_id,
             actual_interval_confirmed_at
      FROM live_data_sheets
      WHERE business_date >= $1::date
        AND account_id IS NOT NULL
        AND actual_interval_confirmed_at IS NOT NULL
      ORDER BY business_date, id
    `, [ACCOUNT_TARGET_EFFECTIVE_FROM]),
    pool.query(`
      SELECT installation.id AS installation_id, installation.device_id,
             device.label AS device_label, device.status AS device_status,
             installation.extension_version, installation.capabilities,
             installation.capabilities_reported_at, installation.last_seen_at
      FROM browser_plugin_installations AS installation
      LEFT JOIN browser_session_devices AS device ON device.id = installation.device_id
      ORDER BY installation.last_seen_at DESC, installation.id
    `),
    pool.query(`
      SELECT enabled, enabled_at
      FROM browser_session_account_target_rollout
      WHERE singleton = TRUE
      LIMIT 1
    `),
  ]);
  return {
    connections: connections.rows,
    futureUnresolvedSchedules: futureUnresolvedSchedules.rows,
    activeUnresolvedSheets: activeUnresolvedSheets.rows,
    liveAccounts: liveAccounts.rows,
    roomAccounts: roomAccounts.rows,
    scheduleEntries: scheduleEntries.rows,
    actualSheets: actualSheets.rows,
    installations: installations.rows,
    rollout: rollout.rows[0] || null,
  };
}

function writeReport(report, output) {
  const payload = `${JSON.stringify(report, null, 2)}\n`;
  if (!output) {
    process.stdout.write(payload);
    return;
  }
  const resolved = path.resolve(process.cwd(), output);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, payload, "utf8");
  process.stdout.write(`Account-target migration audit written to ${resolved}\n`);
}

function compactReport(report) {
  return {
    generatedAt: report.generatedAt,
    readOnly: report.readOnly,
    effectiveFromDate: report.effectiveFromDate,
    rollout: report.rollout,
      summary: report.summary,
    canonicalIdentityConflicts: report.canonicalIdentityConflicts,
    activeLeaseConflicts: report.activeLeaseConflicts,
    accountIntervalOverlaps: report.accountIntervalOverlaps,
    accountIdentityCandidates: report.accountIdentityCandidates.map((candidate) => ({
      normalizedName: candidate.normalizedName,
      roomId: candidate.roomId,
      roomName: candidate.roomName,
      displayName: candidate.displayName,
      resolution: candidate.resolution,
      referenceCount: candidate.references.length,
      confirmedAccounts: candidate.confirmedAccounts,
    })),
  };
}

async function main() {
  const options = readOptions();
  const connectionString = text(process.env.DATABASE_URL);
  if (!connectionString) throw new Error("DATABASE_URL is required");
  const pool = new Pool({ connectionString, max: 3 });
  try {
    const report = buildReport(await loadAuditData(pool));
    writeReport(options.summary ? compactReport(report) : report, options.output);
    if (options.verify) {
      const failures = verifyReport(report);
      if (failures.length) {
        process.stderr.write(`Account-target migration audit blocked: ${JSON.stringify(failures)}\n`);
        process.exitCode = 2;
      }
    }
  } finally {
    await pool.end();
  }
}

if (require.main === module || process.argv[1] === "-") {
  main().catch((error) => {
    process.stderr.write(`${error.stack || error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = {
  buildReport,
  listAccountIntervalOverlaps,
  listActiveLeaseConflicts,
  listCanonicalIdentityConflicts,
  compactReport,
  readOptions,
  verifyReport,
};
