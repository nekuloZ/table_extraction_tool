const { withTransaction } = require("./transaction");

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

    async listMaterialContextsByBusinessDate(businessDate) {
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
          ORDER BY entry.start_minute, entry.room_name, entry.id
        `,
        [businessDate]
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
          ORDER BY created_at DESC, id DESC
        `,
        [qianchuanDataSheetId]
      );
      const items = await pool.query(
        `
          SELECT
            item.*,
            batch.business_date,
            batch.room_name,
            batch.host_name,
            batch.account_name,
            batch.operator_name,
            batch.created_at AS captured_at,
            batch.summary AS batch_summary
          FROM qianchuan_material_items item
          JOIN qianchuan_material_batches batch ON batch.id = item.batch_id
          WHERE batch.qianchuan_data_sheet_id = $1
          ORDER BY batch.created_at DESC, item.spend DESC NULLS LAST, item.id
        `,
        [qianchuanDataSheetId]
      );
      return { batches: batches.rows, items: items.rows };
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
      if (tabType && tabType !== "all") {
        params.push(tabType);
        conditions.push(`batch.tab_type = $${params.length}`);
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
      const items = await pool.query(
        `
          SELECT
            item.*,
            batch.business_date,
            batch.room_name,
            batch.host_name,
            batch.account_name,
            batch.operator_name,
            batch.created_at AS captured_at,
            batch.summary AS batch_summary
          FROM qianchuan_material_items item
          JOIN qianchuan_material_batches batch ON batch.id = item.batch_id
          WHERE ${whereClause}
          ORDER BY
            batch.created_at DESC,
            item.spend DESC NULLS LAST,
            item.id
        `,
        params
      );
      return { batches: batches.rows, items: items.rows };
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
            SELECT *
            FROM qianchuan_material_batches
            WHERE capture_task_id = $1
              AND tab_type = $2
              AND status = 'completed'
            ORDER BY created_at DESC, id DESC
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
            SELECT *
            FROM qianchuan_material_batches
            WHERE executor_capture_task_id = $1
              AND tab_type = $2
              AND status = 'completed'
            ORDER BY created_at DESC, id DESC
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

    async createBatchWithItems(input) {
      return withTransaction(pool, async (client) => {
        const batchResult = await client.query(
          `
            INSERT INTO qianchuan_material_batches (
              qianchuan_data_sheet_id, live_data_sheet_id, capture_task_id,
              executor_capture_task_id,
              business_date, room_name, host_name, account_name, operator_name,
              tab_type, source, status, total_items, summary, raw_payload
            )
            VALUES (
              $1, $2, $3, $4,
              $5, $6, $7, $8, $9,
              $10, $11, 'completed', $12, $13::jsonb, $14::jsonb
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
            input.tabType,
            input.source,
            input.items.length,
            JSON.stringify(input.summary || {}),
            JSON.stringify(input.rawPayload || {}),
          ]
        );
        const batch = batchResult.rows[0];
        const items = [];

        for (const item of input.items) {
          const itemResult = await client.query(
            `
              INSERT INTO qianchuan_material_items (
                batch_id, tab_type, material_id, title,
                impressions, clicks, click_rate, conversion_rate, orders,
                revenue, revenue_share, spend, spend_share, pay_roi,
                average_order_value, cost_per_order,
                thousand_impression_revenue, thousand_impression_orders,
                net_roi, one_hour_refund_rate, raw_row
              )
              VALUES (
                $1, $2, $3, $4,
                $5, $6, $7, $8, $9,
                $10, $11, $12, $13, $14,
                $15, $16,
                $17, $18,
                $19, $20, $21::jsonb
              )
              RETURNING *
            `,
            [
              batch.id,
              item.tabType,
              item.materialId,
              item.title,
              item.impressions,
              item.clicks,
              item.clickRate,
              item.conversionRate,
              item.orders,
              item.revenue,
              item.revenueShare,
              item.spend,
              item.spendShare,
              item.payRoi,
              item.averageOrderValue,
              item.costPerOrder,
              item.thousandImpressionRevenue,
              item.thousandImpressionOrders,
              item.netRoi,
              item.oneHourRefundRate,
              JSON.stringify(item.rawRow || {}),
            ]
          );
          items.push(itemResult.rows[0]);
        }

        return { batch, items };
      });
    },
  };
}

module.exports = {
  createQianchuanMaterialRepository,
};
