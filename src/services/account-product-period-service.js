const { isDeepStrictEqual } = require("node:util");
const { withTransaction } = require("../db/repositories/transaction");
const { toShanghaiDate } = require("../db/time");
const { normalizeProductName, normalizePeriods, applyPeriodOperation } = require("../domain/account-product-period");

function fail(code, status = 400, details) {
  throw Object.assign(new Error(code), { code, status, expose: true, ...(details ? { details } : {}) });
}

function integer(value, code, minimum = 1) {
  if (!["number", "string"].includes(typeof value) || !/^\d+$/.test(String(value)) ||
      !Number.isSafeInteger(Number(value)) || Number(value) < minimum) fail(code);
  return Number(value);
}

function normalizeOperation(value) {
  const fields = { replace: ["type", "startDate", "endDate", "productId"],
    clear: ["type", "startDate", "endDate"], switch: ["type", "startDate", "productId"],
    cancel: ["type", "startDate"] };
  const allowed = value && fields[value.type];
  if (!Array.isArray(allowed) || Object.keys(value).some(key => !allowed.includes(key))) {
    fail("PRODUCT_PERIOD_OPERATION_INVALID");
  }
  const finite = ["replace", "clear"].includes(value.type);
  if (finite && value.endDate == null) fail("PRODUCT_PERIOD_DATE_INVALID");
  // 复用领域的日期/区间校验；回执查询前不执行依赖当前日期或当前配置的业务判断。
  const [range] = normalizePeriods([{ productId: 1, startDate: value.startDate,
    endDate: finite ? value.endDate : null }]);
  const operation = { type: value.type, startDate: range.startDate };
  if (finite) operation.endDate = range.endDate;
  if (["replace", "switch"].includes(value.type)) operation.productId = integer(value.productId, "PRODUCT_ID_INVALID");
  return operation;
}

function createAccountProductPeriodService({ pool, repository, now = () => new Date() }) {
  async function guarded(work) {
    try { return await work(); } catch (error) {
      if (error.expose) throw error;
      if (["PRODUCT_NAME_INVALID", "PRODUCT_ID_INVALID", "PRODUCT_PERIOD_DATE_INVALID",
        "PRODUCT_PERIOD_RANGE_INVALID", "PRODUCT_PERIOD_OPERATION_INVALID", "PRODUCT_PERIODS_INVALID"].includes(error.code)) {
        fail(error.code);
      }
      if (["PRODUCT_PERIOD_NOT_FUTURE", "PRODUCT_PERIOD_NOT_FOUND", "PRODUCT_PERIOD_NO_PREDECESSOR",
        "PRODUCT_PERIOD_FUTURE_CONFLICT", "PRODUCT_PERIOD_OVERLAP"].includes(error.code)) {
        fail(error.code, 409, error.conflicts ? { conflicts: error.conflicts } : undefined);
      }
      if (error.code === "23505" && error.constraint === "operating_products_name_unique") fail("PRODUCT_NAME_CONFLICT", 409);
      if (error.code === "23505" && error.constraint === "account_product_period_changes_pkey") fail("PRODUCT_OPERATION_CONFLICT", 409);
      if (error.code === "23P01") fail("PRODUCT_PERIOD_OVERLAP", 409);
      throw error;
    }
  }

  function requireAccount(account) {
    if (!account) fail("ACCOUNT_NOT_FOUND", 404);
    if (account.status !== "confirmed" || account.merged_into_account_id != null) fail("ACCOUNT_NOT_ACTIVE", 409);
    return integer(account.product_period_revision, "PRODUCT_REVISION_INVALID", 0);
  }

  async function calculate(accountId, operation, client) {
    if (operation.productId && !(await repository.getProduct(operation.productId, { client }))) fail("PRODUCT_NOT_FOUND", 404);
    const before = normalizePeriods(await repository.listPeriods(accountId, { client }));
    const after = applyPeriodOperation(before, operation, { today: toShanghaiDate(now()) });
    return { before, after };
  }

  async function read(accountId, operation) {
    return withTransaction(pool, async client => {
      await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const revision = requireAccount(await repository.getAccount(accountId, { client }));
      if (operation) return { accountId, revision, operation, ...await calculate(accountId, operation, client) };
      return { accountId, revision, periods: normalizePeriods(await repository.listPeriods(accountId, { client })) };
    });
  }

  return {
    listProducts: () => guarded(() => repository.listProducts()),
    createProduct: input => guarded(() => repository.createProduct(normalizeProductName(input?.name))),
    renameProduct: (id, input) => guarded(async () => {
      const product = await repository.renameProduct(integer(id, "PRODUCT_ID_INVALID"), normalizeProductName(input?.name));
      if (!product) fail("PRODUCT_NOT_FOUND", 404);
      return product;
    }),
    getPeriods: id => guarded(() => read(integer(id, "ACCOUNT_ID_INVALID"))),
    preview: (id, input) => guarded(() => read(integer(id, "ACCOUNT_ID_INVALID"), normalizeOperation(input?.operation))),
    apply: (id, input) => guarded(async () => {
      const accountId = integer(id, "ACCOUNT_ID_INVALID");
      if (typeof input?.operationId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.operationId)) {
        fail("PRODUCT_OPERATION_ID_INVALID");
      }
      const operationId = input.operationId.toLowerCase();
      const expectedRevision = integer(input.expectedRevision, "PRODUCT_REVISION_INVALID", 0);
      const operation = normalizeOperation(input.operation);
      const request = { expectedRevision, operation };
      return withTransaction(pool, async client => {
        const account = await repository.getAccount(accountId, { client, forUpdate: true });
        if (!account) fail("ACCOUNT_NOT_FOUND", 404);
        const receipt = await repository.getOperation(operationId, { client });
        if (receipt) {
          if (Number(receipt.account_id) !== accountId || !isDeepStrictEqual(receipt.request_payload, request)) {
            fail("PRODUCT_OPERATION_CONFLICT", 409);
          }
          return receipt.result;
        }
        const revision = requireAccount(account);
        if (revision !== expectedRevision) fail("PRODUCT_REVISION_CONFLICT", 409, { currentRevision: revision });
        const { before, after } = await calculate(accountId, operation, client);
        await repository.replacePeriods(accountId, after, { client });
        const advanced = await repository.advanceRevision(accountId, expectedRevision, { client });
        if (!advanced) fail("PRODUCT_REVISION_CONFLICT", 409);
        const result = { operationId, accountId, revision: Number(advanced.product_period_revision), before, after };
        await repository.appendChange({ operationId, accountId, request, beforeRevision: revision, before, after, result }, { client });
        return result;
      });
    }),
  };
}

module.exports = { createAccountProductPeriodService };
