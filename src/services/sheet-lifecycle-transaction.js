const { withTransaction } = require("../db/repositories/transaction");
const {
  requiredExpectedRevision,
  sheetError,
  sheetRevisionConflict,
} = require("./sheet-errors");

function readField(row, snake) {
  const camel = snake.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
  return row?.[snake] ?? row?.[camel];
}

function normalizePartition({ domain, roomId, accountName }) {
  const stableRoomId = Number(roomId);
  const stableAccount = String(accountName || "").trim().toLowerCase();
  if (!domain || !Number.isInteger(stableRoomId) || stableRoomId <= 0 || !stableAccount) {
    throw sheetError("接播校验缺少稳定直播间或账号标识", {
      status: 409,
      code: "SHEET_PREDECESSOR_INVALID",
    });
  }
  return `${domain}:${stableRoomId}:${stableAccount}`;
}

function partitionForSheet(sheet, domain) {
  return normalizePartition({
    domain,
    roomId: readField(sheet, "room_id"),
    accountName: readField(sheet, "account_name"),
  });
}

async function acquirePartitionLocks(client, partitions) {
  const ordered = [...new Set(partitions)].sort();
  for (const partition of ordered) {
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [partition]
    );
  }
}

async function lockSheets(repository, ids) {
  const orderedIds = [...new Set(ids.map(Number).filter(Number.isInteger))].sort(
    (left, right) => left - right
  );
  const rows = [];
  for (const id of orderedIds) {
    const row = await repository.getSheetForUpdate(id);
    if (!row) {
      throw sheetError("数据单不存在", {
        status: 404,
        code: "SHEET_NOT_FOUND",
        details: { sheetId: id },
      });
    }
    rows.push(row);
  }
  return rows;
}

async function runSheetLifecycleTransaction({
  pool,
  repository,
  sheetId,
  expectedRevision,
  domain,
  additionalSheetIds = [],
  resolveAdditionalSheetIds = null,
  resolveAdditionalPartitions = null,
  operation,
}) {
  const requiredRevision = requiredExpectedRevision(expectedRevision);
  if (!pool?.connect) {
    throw sheetError("数据单事务能力不可用", {
      status: 503,
      code: "SHEET_TRANSACTION_UNAVAILABLE",
    });
  }
  if (!repository?.withClient || !repository?.getSheetForUpdate) {
    throw sheetError("数据单仓库不支持事务写入", {
      status: 503,
      code: "SHEET_TRANSACTION_UNAVAILABLE",
    });
  }

  return withTransaction(pool, async (client) => {
    const scopedRepository = repository.withClient(client);
    const resolvedAdditionalSheetIds = resolveAdditionalSheetIds
      ? await resolveAdditionalSheetIds({
          client,
          repository: scopedRepository,
          sheetId: Number(sheetId),
        })
      : [];
    const lockedRows = await lockSheets(scopedRepository, [
      sheetId,
      ...additionalSheetIds,
      ...(resolvedAdditionalSheetIds || []),
    ]);
    const sheet = lockedRows.find((row) => Number(row.id) === Number(sheetId));
    const actualRevision = Number(readField(sheet, "revision"));
    if (actualRevision !== requiredRevision) {
      throw sheetRevisionConflict({
        sheetId: Number(sheet.id),
        expectedRevision: requiredRevision,
        actualRevision,
      });
    }
    const additionalPartitions = resolveAdditionalPartitions
      ? await resolveAdditionalPartitions({
          client,
          repository: scopedRepository,
          sheet,
          partitionForSheet: (row) => partitionForSheet(row, domain),
        })
      : [];
    await acquirePartitionLocks(client, [
      partitionForSheet(sheet, domain),
      ...(additionalPartitions || []),
    ]);
    return operation({
      client,
      repository: scopedRepository,
      sheet,
      expectedRevision: requiredRevision,
      lockedSheets: lockedRows,
      lockSheets: async (ids) => lockSheets(scopedRepository, ids),
      lockPartitions: async (partitions) => acquirePartitionLocks(client, partitions),
      partitionForSheet: (row) => partitionForSheet(row, domain),
    });
  });
}

module.exports = {
  acquirePartitionLocks,
  lockSheets,
  partitionForSheet,
  runSheetLifecycleTransaction,
};
