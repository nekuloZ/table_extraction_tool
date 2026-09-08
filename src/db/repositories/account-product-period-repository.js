const { normalizeProductName, normalizePeriods } = require("../../domain/account-product-period");

// 时间段、版本和回执由上层 withTransaction 的同一 client 编排；此层不自行提交。
function createAccountProductPeriodRepository(pool) {
  function writer(client) {
    if (!client || client === pool || typeof client.query !== "function") {
      throw new Error("ACCOUNT_PRODUCT_TRANSACTION_CLIENT_REQUIRED");
    }
    return client;
  }
  return {
    async listProducts({ client = pool } = {}) {
      return (await client.query("SELECT id, name FROM operating_products ORDER BY id")).rows;
    },
    async listPeriodsForRanges(ranges, { client = pool } = {}) {
      return (await client.query(`SELECT account_id AS "accountId", product_id AS "productId",
        start_date::text AS "startDate", end_date::text AS "endDate"
        FROM account_product_periods p
        WHERE EXISTS (SELECT 1 FROM jsonb_to_recordset($1::jsonb) AS r("startDate" date, "endDate" date)
          WHERE p.start_date <= r."endDate" AND (p.end_date IS NULL OR p.end_date >= r."startDate"))
        ORDER BY account_id, start_date`, [JSON.stringify(ranges)])).rows;
    },
    async getProduct(id, { client = pool } = {}) {
      return (await client.query("SELECT id, name FROM operating_products WHERE id = $1", [id])).rows[0] || null;
    },
    async createProduct(name, { client = pool } = {}) {
      return (await client.query("INSERT INTO operating_products (name) VALUES ($1) RETURNING id, name",
        [normalizeProductName(name)])).rows[0];
    },
    async renameProduct(id, name, { client = pool } = {}) {
      return (await client.query(
        "UPDATE operating_products SET name = $2, updated_at = NOW() WHERE id = $1 RETURNING id, name",
        [id, normalizeProductName(name)])).rows[0] || null;
    },
    async getAccount(accountId, { client = pool, forUpdate = false } = {}) {
      if (forUpdate) writer(client);
      return (await client.query(
        `SELECT id, status, merged_into_account_id, product_period_revision
         FROM live_accounts WHERE id = $1 ${forUpdate ? "FOR UPDATE" : ""}`,
        [accountId])).rows[0] || null;
    },
    async listPeriods(accountId, { client = pool } = {}) {
      return (await client.query(
        `SELECT product_id AS "productId", start_date::text AS "startDate", end_date::text AS "endDate"
         FROM account_product_periods WHERE account_id = $1 ORDER BY start_date`, [accountId])).rows;
    },
    async replacePeriods(accountId, periods, { client } = {}) {
      writer(client);
      const normalized = normalizePeriods(periods);
      await client.query("DELETE FROM account_product_periods WHERE account_id = $1", [accountId]);
      if (normalized.length) await client.query(
        `INSERT INTO account_product_periods (account_id, product_id, start_date, end_date)
         SELECT $1, row."productId", row."startDate", row."endDate"
         FROM jsonb_to_recordset($2::jsonb) AS row("productId" BIGINT, "startDate" DATE, "endDate" DATE)`,
        [accountId, JSON.stringify(normalized)]);
    },
    async advanceRevision(accountId, expectedRevision, { client } = {}) {
      return (await writer(client).query(
        `UPDATE live_accounts SET product_period_revision = product_period_revision + 1
         WHERE id = $1 AND product_period_revision = $2
         RETURNING product_period_revision`, [accountId, expectedRevision])).rows[0] || null;
    },
    async getOperation(operationId, { client = pool } = {}) {
      return (await client.query(
        "SELECT * FROM account_product_period_changes WHERE operation_id = $1", [operationId])).rows[0] || null;
    },
    async appendChange({ operationId, accountId, request, beforeRevision, before, after, result }, { client } = {}) {
      return (await writer(client).query(
        `INSERT INTO account_product_period_changes
         (operation_id, account_id, request_payload, before_revision, after_revision, before_periods, after_periods, result)
         VALUES ($1, $2, $3::jsonb, $4::bigint, $4::bigint + 1, $5::jsonb, $6::jsonb, $7::jsonb)
         RETURNING *`,
        [operationId, accountId, JSON.stringify(request), beforeRevision,
          JSON.stringify(before), JSON.stringify(after), JSON.stringify(result)])).rows[0];
    },
  };
}
module.exports = { createAccountProductPeriodRepository };
