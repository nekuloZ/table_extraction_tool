const { withTransaction } = require("./transaction");
const { createAccountProductPeriodRepository } = require("./account-product-period-repository");
const { createLiveDataSheetRepository } = require("./live-data-sheet-repository");

function selectionError(code, message, status = 404) {
  throw Object.assign(new Error(message), { code, status, expose: true });
}

// Only confirmed profile mapping joins the two namespaces; names are display-only.
const targetSelect = (extraFields = "") => `SELECT t.id, t.name, t.target_kind, t.analysis_segment, p.uid AS profile_uid,
  p.name AS profile_name, p.metadata_revision, (NULLIF(p.avatar_object_key, '') IS NOT NULL) AS has_avatar ${extraFields}
  FROM competitor_watch_targets t
  LEFT JOIN competitor_profiles p ON p.uid = t.confirmed_profile_uid
  WHERE t.deleted_at IS NULL`;

function createAccountBenchmarkRepository({ pool,
  productRepository = createAccountProductPeriodRepository(pool),
  liveRepository = createLiveDataSheetRepository(pool) }) {
  async function snapshot(operation) {
    return withTransaction(pool, async client => {
      await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      return operation(client);
    });
  }
  async function ownAccounts(client, scope) {
    if (!scope.productId) return [];
    return (await client.query(
      `SELECT a.id, a.display_name AS name FROM live_accounts a
       WHERE a.merged_into_account_id IS NULL AND EXISTS (
         SELECT 1 FROM account_product_periods p WHERE p.account_id = a.id AND p.product_id = $1
         AND p.start_date <= $3::date AND (p.end_date IS NULL OR p.end_date >= $2::date))
       ORDER BY a.id`, [scope.productId, scope.startDate, scope.endDate])).rows;
  }
  async function product(client, productId) {
    const value = await productRepository.getProduct(productId, { client });
    if (!value) selectionError("PRODUCT_NOT_FOUND", "经营品不存在");
    return value;
  }
  return {
    readOptions(scope) {
      return snapshot(async client => {
        if (scope.productId) await product(client, scope.productId);
        return {
          products: await productRepository.listProducts({ client }),
          ownAccounts: await ownAccounts(client, scope),
          targets: (await client.query(targetSelect(`,
            CASE WHEN p.uid IS NULL THEN NULL ELSE EXISTS (
              SELECT 1 FROM competitor_live_sessions s WHERE s.profile_uid = p.uid
                AND s.live_started_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Shanghai')
                AND s.live_started_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Shanghai')
            ) END AS has_samples`) + " ORDER BY t.id", [scope.startDate, scope.endDate])).rows,
        };
      });
    },
    readOverview(scope) {
      return snapshot(async client => {
        const selectedProduct = await product(client, scope.productId);
        const selectedOwn = (await ownAccounts(client, scope)).filter(row => scope.ownAccountIds.includes(Number(row.id)));
        if (selectedOwn.length!==scope.ownAccountIds.length) selectionError("OWN_ACCOUNT_OUT_OF_SCOPE", "自家账号不存在或不在所选经营期内", 422);
        const targets = (await client.query(targetSelect() + " AND t.id = ANY($1::bigint[]) ORDER BY t.id",
          [scope.competitorTargetIds])).rows;
        if (targets.length !== scope.competitorTargetIds.length) {
          selectionError("COMPETITOR_TARGET_NOT_FOUND", "同行目标不存在或已删除");
        }
        // Follow explicit predecessor edges only. UNION also terminates corrupt cycles.
        // NOT MATERIALIZED keeps anchor date/account predicates available to the planner.
        const evidence = await client.query(
          `WITH RECURSIVE nodes AS NOT MATERIALIZED (
             SELECT s.id, s.business_date, s.predecessor_sheet_id FROM live_data_sheets s
             LEFT JOIN comparison_account_aliases a ON a.room_id = s.room_id
               AND a.source = 'live' AND a.alias_key = LOWER(BTRIM(s.account_name))
             LEFT JOIN comparison_accounts c ON c.id = a.account_id
             WHERE s.occurrence_state = 'recorded' AND COALESCE(s.account_id, c.live_account_id) = ANY($1::bigint[])
           ), evidence(id, predecessor_sheet_id) AS (
             SELECT id, predecessor_sheet_id FROM nodes WHERE business_date BETWEEN $2::date AND $3::date
             UNION
             SELECT p.id, p.predecessor_sheet_id FROM evidence e JOIN nodes p ON p.id = e.predecessor_sheet_id
           ) SELECT id FROM evidence ORDER BY id`,
          [scope.ownAccountIds, scope.startDate, scope.endDate]);
        const ownSheets = await liveRepository.withClient(client).listComparisonRange({
          startDate: scope.startDate, endDate: scope.endDate, evidenceIds: evidence.rows.map(row => row.id),
        });
        const periods = (await client.query(`SELECT account_id AS "accountId", product_id AS "productId",
          start_date::text AS "startDate", end_date::text AS "endDate"
          FROM account_product_periods WHERE account_id=ANY($1::bigint[]) ORDER BY account_id,start_date`,[scope.ownAccountIds])).rows;
        const profileUids = [...new Set(targets.map(row => row.profile_uid).filter(Boolean))];
        const sessions = (await client.query(
          `SELECT id, profile_uid, live_started_at, duration_seconds, viewers, transaction_users, scraped_at,
             jsonb_build_object('rowByHeader', jsonb_build_object(
               '观看人数', raw_row->'rowByHeader'->'观看人数',
               '成交人数', raw_row->'rowByHeader'->'成交人数')) AS raw_row
           FROM competitor_live_sessions
           WHERE profile_uid = ANY($1::text[])
             AND live_started_at >= ($2::date::timestamp AT TIME ZONE 'Asia/Shanghai')
             AND live_started_at < (($3::date + 1)::timestamp AT TIME ZONE 'Asia/Shanghai')
           ORDER BY profile_uid, live_started_at, id`, [profileUids, scope.startDate, scope.endDate])).rows;
        const byProfile = new Map();
        for (const row of sessions) {
          if (!byProfile.has(row.profile_uid)) byProfile.set(row.profile_uid, []);
          byProfile.get(row.profile_uid).push(row);
        }
        const byTarget = new Map(targets.map(row => [Number(row.id), row]));
        const competitors = scope.competitorTargetIds.map(targetId => {
          const target = byTarget.get(targetId);
          return { targetId, profileUid: target.profile_uid,
            sessions: byProfile.get(target.profile_uid) || [] };
        });
        return { product: selectedProduct, own:selectedOwn.find(row=>Number(row.id)===scope.baselineAccountId),
          ownAccounts:selectedOwn, targets, ownSheets, periods, competitors };
      });
    },
  };
}
module.exports = { createAccountBenchmarkRepository };
