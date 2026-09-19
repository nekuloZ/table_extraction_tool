const { withTransaction } = require("./transaction");

function attachBatchContext(row, batch) {
  return {
    ...row,
    business_date: batch.business_date,
    room_name: batch.room_name,
    host_name: batch.host_name,
    account_name: batch.account_name,
    operator_name: batch.operator_name,
    captured_at: batch.captured_at || batch.created_at,
    batch_summary: batch.summary,
  };
}

function createQianchuanMaterialRepository(pool) {
  return {
    async getQianchuanSheet(id) {
      const result = await pool.query(
        `
          SELECT *
          FROM qianchuan_data_sheets
          WHERE id = $1
          LIMIT 1
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async listCaptureTasksByBusinessDate(businessDate) {
      const result = await pool.query(
        `
          SELECT
            sheet.*,
            link.qianchuan_url,
            latest_batch.id AS latest_batch_id,
            latest_batch.created_at AS latest_captured_at,
            latest_batch.summary AS latest_summary,
            latest_batch.total_items AS latest_total_items,
            latest_task.id AS latest_capture_task_id,
            latest_task.status AS latest_capture_task_status,
            latest_task.error_code AS latest_capture_error_code,
            latest_task.error_message AS latest_capture_error_message,
            latest_task.executor_id AS latest_capture_executor_id
          FROM qianchuan_data_sheets sheet
          LEFT JOIN qianchuan_material_links link
            ON LOWER(link.room_name) = LOWER(sheet.room_name)
           AND LOWER(link.account_name) = LOWER(sheet.account_name)
          LEFT JOIN LATERAL (
            SELECT batch.*
            FROM qianchuan_material_batches batch
            WHERE batch.qianchuan_data_sheet_id = sheet.id
            ORDER BY batch.created_at DESC, batch.id DESC
            LIMIT 1
          ) latest_batch ON TRUE
          LEFT JOIN LATERAL (
            SELECT task.*
            FROM capture_tasks task
            WHERE task.target_type = 'qianchuan_material_sheet'
              AND task.target_id = sheet.id
            ORDER BY task.created_at DESC, task.id DESC
            LIMIT 1
          ) latest_task ON TRUE
          WHERE sheet.business_date = $1
          ORDER BY sheet.start_minute, sheet.room_name, sheet.id
        `,
        [businessDate]
      );
      return result.rows;
    },

    async listMaterialContextsByBusinessDate(businessDate, scope = null) {
      const result = await pool.query(
        `
          SELECT
            entry.id AS schedule_entry_id,
            entry.schedule_date AS business_date,
            entry.room_name,
            entry.host_names,
            entry.account_name,
            entry.operator_name,
            entry.start_minute,
            entry.end_minute,
            link.qianchuan_url
          FROM schedule_entries entry
          LEFT JOIN qianchuan_material_links link
            ON LOWER(link.room_name) = LOWER(entry.room_name)
           AND LOWER(link.account_name) = LOWER(entry.account_name)
          WHERE entry.schedule_date = $1
            AND COALESCE(entry.account_name, '') <> ''
            ${scope ? `AND EXISTS (
              SELECT 1 FROM live_data_sheets l
              JOIN browser_session_connections c ON c.account_id = l.account_id
              JOIN browser_session_devices d ON d.id = c.owner_device_id
              WHERE l.schedule_entry_id = entry.id
                AND l.status <> 'not_started' AND COALESCE(l.occurrence_state, '') <> 'not_started'
                AND c.connection_id = $2 AND c.account_id = $3
                AND c.source_type = 'qianchuan' AND c.lifecycle_state = 'active'
                AND c.container_id = $4 AND c.rebound_at IS NOT NULL
                AND d.id = $5 AND d.status = 'authorized' AND d.credential_hash = $6
            )` : ''}
          ORDER BY entry.start_minute, entry.room_name, entry.id
        `,
        scope ? [businessDate, scope.connectionId, scope.accountId, scope.containerId,
          scope.deviceId, scope.credentialHash] : [businessDate]
      );
      return result.rows;
    },

    async getMaterialLink({ roomName, accountName }) {
      const result = await pool.query(
        `
          SELECT *
          FROM qianchuan_material_links
          WHERE LOWER(room_name) = LOWER($1)
            AND LOWER(account_name) = LOWER($2)
          LIMIT 1
        `,
        [roomName, accountName]
      );
      return result.rows[0] || null;
    },

    async upsertMaterialLink({ roomName, accountName, qianchuanUrl }) {
      const result = await pool.query(
        `
          INSERT INTO qianchuan_material_links (
            room_name, account_name, qianchuan_url
          )
          VALUES ($1, $2, $3)
          ON CONFLICT (room_name, account_name)
          DO UPDATE SET
            qianchuan_url = EXCLUDED.qianchuan_url,
            updated_at = NOW()
          RETURNING *
        `,
        [roomName, accountName, qianchuanUrl]
      );
      return result.rows[0] || null;
    },

    async listBySheetId(qianchuanDataSheetId) {
      const batches = await pool.query(
        `
          SELECT *
          FROM qianchuan_material_batches
          WHERE qianchuan_data_sheet_id = $1
            AND status = 'completed'
          ORDER BY created_at DESC, id DESC
        `,
        [qianchuanDataSheetId]
      );
      const tabSnapshots = await pool.query(
        `
          SELECT
            snapshot.*,
            batch.business_date,
            batch.room_name,
            batch.host_name,
            batch.account_name,
            batch.operator_name,
            COALESCE(batch.captured_at, batch.created_at) AS captured_at,
            batch.summary AS batch_summary
          FROM qianchuan_material_tab_snapshots snapshot
          JOIN qianchuan_material_batches batch ON batch.id = snapshot.batch_id
          WHERE batch.qianchuan_data_sheet_id = $1
            AND batch.status = 'completed'
          ORDER BY
            COALESCE(batch.captured_at, batch.created_at) DESC,
            snapshot.tab_type,
            snapshot.id
        `,
        [qianchuanDataSheetId]
      );
      const assetSnapshots = await pool.query(
        `
          SELECT
            snapshot.*,
            batch.business_date,
            batch.room_name,
            batch.host_name,
            batch.account_name,
            batch.operator_name,
            COALESCE(batch.captured_at, batch.created_at) AS captured_at,
            batch.summary AS batch_summary
          FROM qianchuan_material_asset_snapshots snapshot
          JOIN qianchuan_material_batches batch ON batch.id = snapshot.batch_id
          WHERE batch.qianchuan_data_sheet_id = $1
            AND batch.status = 'completed'
          ORDER BY
            COALESCE(batch.captured_at, batch.created_at) DESC,
            snapshot.spend DESC NULLS LAST,
            snapshot.id
        `,
        [qianchuanDataSheetId]
      );
      return {
        batches: batches.rows,
        tabSnapshots: tabSnapshots.rows,
        assetSnapshots: assetSnapshots.rows,
        items: assetSnapshots.rows,
      };
    },

    async listByScope({
      fromDate,
      toDate,
      roomName = "",
      accountName = "",
      tabType = "all",
    }) {
      const conditions = [
        "batch.business_date >= $1",
        "batch.business_date <= $2",
        "batch.status = 'completed'",
      ];
      const params = [fromDate, toDate];

      if (roomName) {
        params.push(roomName);
        conditions.push(`LOWER(batch.room_name) = LOWER($${params.length})`);
      }
      if (accountName) {
        params.push(accountName);
        conditions.push(`LOWER(batch.account_name) = LOWER($${params.length})`);
      }
      const whereClause = conditions.join(" AND ");
      const batches = await pool.query(
        `
          SELECT batch.*
          FROM qianchuan_material_batches batch
          WHERE ${whereClause}
          ORDER BY batch.created_at DESC, batch.id DESC
        `,
        params
      );
      const childParams = [...params];
      const tabFilter =
        tabType && tabType !== "all"
          ? (() => {
              childParams.push(tabType);
              return `AND snapshot.tab_type = $${childParams.length}`;
            })()
          : "";
      const tabSnapshots = await pool.query(
        `
          SELECT
            snapshot.*,
            batch.business_date,
            batch.room_name,
            batch.host_name,
            batch.account_name,
            batch.operator_name,
            COALESCE(batch.captured_at, batch.created_at) AS captured_at,
            batch.summary AS batch_summary
          FROM qianchuan_material_tab_snapshots snapshot
          JOIN qianchuan_material_batches batch ON batch.id = snapshot.batch_id
          WHERE ${whereClause}
            ${tabFilter}
          ORDER BY
            COALESCE(batch.captured_at, batch.created_at) DESC,
            snapshot.tab_type,
            snapshot.id
        `,
        childParams
      );
      const assetSnapshots = await pool.query(
        `
          SELECT
            snapshot.*,
            batch.business_date,
            batch.room_name,
            batch.host_name,
            batch.account_name,
            batch.operator_name,
            COALESCE(batch.captured_at, batch.created_at) AS captured_at,
            batch.summary AS batch_summary
          FROM qianchuan_material_asset_snapshots snapshot
          JOIN qianchuan_material_batches batch ON batch.id = snapshot.batch_id
          WHERE ${whereClause}
            ${tabFilter}
          ORDER BY
            COALESCE(batch.captured_at, batch.created_at) DESC,
            snapshot.spend DESC NULLS LAST,
            snapshot.id
        `,
        childParams
      );
      return {
        batches: batches.rows,
        tabSnapshots: tabSnapshots.rows,
        assetSnapshots: assetSnapshots.rows,
        items: assetSnapshots.rows,
      };
    },

    async createCaptureTask(input) {
      const result = await pool.query(
        `
          INSERT INTO qianchuan_material_capture_tasks (
            qianchuan_data_sheet_id, token_hash, requested_tabs, expires_at
          )
          VALUES ($1, $2, $3::jsonb, $4)
          RETURNING *
        `,
        [
          input.qianchuanDataSheetId,
          input.tokenHash,
          JSON.stringify(input.requestedTabs || []),
          input.expiresAt,
        ]
      );
      return result.rows[0] || null;
    },

    async getCaptureTaskByTokenHash(tokenHash) {
      const result = await pool.query(
        `
          SELECT task.*, sheet.business_date, sheet.room_name, sheet.host_name,
                 sheet.account_name, sheet.operator_name
          FROM qianchuan_material_capture_tasks task
          JOIN qianchuan_data_sheets sheet
            ON sheet.id = task.qianchuan_data_sheet_id
          WHERE task.token_hash = $1
          LIMIT 1
        `,
        [tokenHash]
      );
      return result.rows[0] || null;
    },

    async findBatchByTaskAndTab({
      captureTaskId = null,
      executorCaptureTaskId = null,
      tabType,
    }) {
      const normalizedTabType = String(tabType || "").trim();
      const directTaskId = Number(captureTaskId);
      if (Number.isInteger(directTaskId) && directTaskId > 0) {
        const result = await pool.query(
          `
            SELECT batch.*
            FROM qianchuan_material_batches batch
            JOIN qianchuan_material_tab_snapshots snapshot
              ON snapshot.batch_id = batch.id
            WHERE batch.capture_task_id = $1
              AND snapshot.tab_type = $2
              AND batch.status = 'completed'
            ORDER BY
              COALESCE(batch.captured_at, batch.created_at) DESC,
              batch.id DESC
            LIMIT 1
          `,
          [directTaskId, normalizedTabType]
        );
        return result.rows[0] || null;
      }

      const executorTaskId = Number(executorCaptureTaskId);
      if (Number.isInteger(executorTaskId) && executorTaskId > 0) {
        const result = await pool.query(
          `
            SELECT batch.*
            FROM qianchuan_material_batches batch
            JOIN qianchuan_material_tab_snapshots snapshot
              ON snapshot.batch_id = batch.id
            WHERE batch.executor_capture_task_id = $1
              AND snapshot.tab_type = $2
              AND batch.status = 'completed'
            ORDER BY
              COALESCE(batch.captured_at, batch.created_at) DESC,
              batch.id DESC
            LIMIT 1
          `,
          [executorTaskId, normalizedTabType]
        );
        return result.rows[0] || null;
      }

      return null;
    },

    async findBatchByImportFingerprint(fingerprint) {
      const text = String(fingerprint || "").trim();
      if (!text) return null;
      const result = await pool.query(
        `
          SELECT *
          FROM qianchuan_material_batches
          WHERE raw_payload->>'importFingerprint' = $1
            AND status = 'completed'
          ORDER BY created_at DESC, id DESC
          LIMIT 1
        `,
        [text]
      );
      return result.rows[0] || null;
    },

    async markCaptureTaskCompleted(id) {
      const result = await pool.query(
        `
          UPDATE qianchuan_material_capture_tasks
          SET status = 'completed',
              completed_at = NOW(),
              error_message = NULL,
              updated_at = NOW()
          WHERE id = $1
          RETURNING *
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async markCaptureTaskFailed(id, message) {
      const result = await pool.query(
        `
          UPDATE qianchuan_material_capture_tasks
          SET status = 'failed',
              error_message = $1,
              updated_at = NOW()
          WHERE id = $2
          RETURNING *
        `,
        [message, id]
      );
      return result.rows[0] || null;
    },

    async createBatchWithSnapshots(input) {
      return withTransaction(pool, async (client) => {
        const batchResult = await client.query(
          `
            INSERT INTO qianchuan_material_batches (
              qianchuan_data_sheet_id, live_data_sheet_id, capture_task_id,
              executor_capture_task_id,
              business_date, room_name, host_name, account_name, operator_name,
              tab_type, source, status, total_items, summary, raw_payload,
              captured_at, page_url, page_title
            )
            VALUES (
              $1, $2, $3, $4,
              $5, $6, $7, $8, $9,
              $10, $11, 'completed', $12, $13::jsonb, $14::jsonb,
              $15, $16, $17
            )
            RETURNING *
          `,
          [
            input.qianchuanDataSheetId,
            input.liveDataSheetId || null,
            input.captureTaskId || null,
            input.executorCaptureTaskId || null,
            input.businessDate,
            input.roomName,
            input.hostName,
            input.accountName,
            input.operatorName || null,
            input.tabType || "unknown",
            input.source,
            input.totalItems || input.assetSnapshots?.length || 0,
            JSON.stringify(input.summary || {}),
            JSON.stringify(input.rawPayload || {}),
            input.capturedAt || null,
            input.pageUrl || null,
            input.pageTitle || null,
          ]
        );
        const batch = batchResult.rows[0];
        const tabSnapshots = [];
        const assetSnapshots = [];

        for (const snapshot of input.tabSnapshots || []) {
          const tabResult = await client.query(
            `
              INSERT INTO qianchuan_material_tab_snapshots (
                batch_id, tab_type, title, total_items,
                impressions, clicks, click_rate, conversion_rate, orders,
                revenue, revenue_share, spend, spend_share, pay_roi,
                average_order_value, cost_per_order,
                thousand_impression_revenue, thousand_impression_orders,
                net_roi, one_hour_refund_rate, raw_summary, raw_row
              )
              VALUES (
                $1, $2, $3, $4,
                $5, $6, $7, $8, $9,
                $10, $11, $12, $13, $14,
                $15, $16,
                $17, $18,
                $19, $20, $21::jsonb, $22::jsonb
              )
              RETURNING *
            `,
            [
              batch.id,
              snapshot.tabType,
              snapshot.title || "",
              snapshot.totalItems || 0,
              snapshot.impressions,
              snapshot.clicks,
              snapshot.clickRate,
              snapshot.conversionRate,
              snapshot.orders,
              snapshot.revenue,
              snapshot.revenueShare,
              snapshot.spend,
              snapshot.spendShare,
              snapshot.payRoi,
              snapshot.averageOrderValue,
              snapshot.costPerOrder,
              snapshot.thousandImpressionRevenue,
              snapshot.thousandImpressionOrders,
              snapshot.netRoi,
              snapshot.oneHourRefundRate,
              JSON.stringify(snapshot.rawSummary || {}),
              JSON.stringify(snapshot.rawRow || {}),
            ]
          );
          tabSnapshots.push(attachBatchContext(tabResult.rows[0], batch));
        }

        for (const snapshot of input.assetSnapshots || []) {
          const assetResult = await client.query(
            `
              INSERT INTO qianchuan_material_asset_snapshots (
                batch_id, tab_type, asset_type, material_id, title,
                impressions, clicks, click_rate, conversion_rate, orders,
                revenue, revenue_share, spend, spend_share, pay_roi,
                average_order_value, cost_per_order,
                thousand_impression_revenue, thousand_impression_orders,
                net_roi, one_hour_refund_rate, raw_row
              )
              VALUES (
                $1, $2, $3, $4, $5,
                $6, $7, $8, $9, $10,
                $11, $12, $13, $14, $15,
                $16, $17,
                $18, $19,
                $20, $21, $22::jsonb
              )
              RETURNING *
            `,
            [
              batch.id,
              snapshot.tabType,
              snapshot.assetType || snapshot.tabType || "video",
              snapshot.materialId,
              snapshot.title,
              snapshot.impressions,
              snapshot.clicks,
              snapshot.clickRate,
              snapshot.conversionRate,
              snapshot.orders,
              snapshot.revenue,
              snapshot.revenueShare,
              snapshot.spend,
              snapshot.spendShare,
              snapshot.payRoi,
              snapshot.averageOrderValue,
              snapshot.costPerOrder,
              snapshot.thousandImpressionRevenue,
              snapshot.thousandImpressionOrders,
              snapshot.netRoi,
              snapshot.oneHourRefundRate,
              JSON.stringify(snapshot.rawRow || {}),
            ]
          );
          assetSnapshots.push(attachBatchContext(assetResult.rows[0], batch));
        }

        return {
          batch,
          tabSnapshots,
          assetSnapshots,
          items: assetSnapshots,
        };
      });
    },

    async createBatchWithItems(input) {
      const tabSnapshot = {
        tabType: input.tabType,
        title: input.tabType === "live_room" ? "直播间画面" : "",
        totalItems: input.summary?.totalItems || input.items?.length || 0,
        impressions: input.summary?.totalImpressions ?? null,
        clicks: input.summary?.totalClicks ?? null,
        orders: input.summary?.totalOrders ?? null,
        revenue: input.summary?.totalRevenue ?? null,
        spend: input.summary?.totalSpend ?? null,
        payRoi: input.summary?.payRoi ?? null,
        rawSummary: input.summary || {},
        rawRow: input.summary || {},
      };
      return this.createBatchWithSnapshots({
        ...input,
        totalItems: input.items?.length || 0,
        tabSnapshots: [tabSnapshot],
        assetSnapshots:
          input.tabType === "live_room"
            ? []
            : (input.items || []).map((item) => ({
                ...item,
                assetType: item.tabType || input.tabType || "video",
              })),
      });
    },
  };
}

module.exports = {
  createQianchuanMaterialRepository,
};
