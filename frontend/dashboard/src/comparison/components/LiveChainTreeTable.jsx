import { useState } from "react";
import { fetchComparisonSheetReview } from "../sheetReviewApi";

const SOURCE_COLUMNS = {
  live: [
    "liveRevenue",
    "netRevenue",
    "dealPeople",
    "cumulativeViewers",
    "exposureCount",
    "onlineViewers",
  ],
  qianchuan: [
    "qianchuanGmv",
    "qianchuanSpend",
    "qianchuanPaymentRoi",
    "qianchuanCostPerThousandExposure",
    "qianchuanViewers",
    "qianchuanOnlineViewers",
  ],
};

const STATUS_LABELS = {
  completed: "已确认",
  pending: "待补录",
  processing: "处理中",
  needs_review: "待核对",
  waiting_predecessor: "等待前序",
  missing_source: "缺少来源",
};

const COVERAGE_LABELS = {
  included: "已纳入",
  pending: "待补录",
  needs_review: "待核对",
  missing_source: "缺少来源",
  identity_unresolved: "身份待确认",
};

function number(value, digits = 0) {
  return new Intl.NumberFormat("zh-CN", {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(value);
}

function formatMetric(metric) {
  if (!metric || metric.value === null || metric.value === undefined) return "-";
  if (metric.kind === "currency") {
    return `¥${number(metric.value, Math.abs(metric.value) % 1 ? 2 : 0)}`;
  }
  if (metric.kind === "percent") return `${number(metric.value, 2)}%`;
  if (metric.kind === "ratio") return number(metric.value, 2);
  return number(metric.value, Math.abs(metric.value) % 1 ? 2 : 0);
}

function minuteLabel(minute) {
  if (!Number.isFinite(minute)) return "--:--";
  const normalized = ((minute % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(
    normalized % 60
  ).padStart(2, "0")}`;
}

function timeRange(startMinute, endMinute) {
  return `${minuteLabel(startMinute)}–${minuteLabel(endMinute)}`;
}

function metricByKey(metrics, key) {
  return metrics?.[key] || null;
}

function metricColumns(source, accounts) {
  const candidates = SOURCE_COLUMNS[source] || [];
  const labels = new Map();
  for (const account of accounts) {
    for (const date of account.dates || []) {
      for (const chain of date.chains || []) {
        for (const [key, metric] of Object.entries(chain.metrics || {})) {
          if (!labels.has(key)) labels.set(key, metric?.label || key);
        }
      }
    }
  }
  return candidates
    .filter((key) => labels.has(key))
    .map((key) => ({ key, label: labels.get(key) }));
}

function MetricStrip({ metrics, columns, dense = false }) {
  if (!columns.length) {
    return <span className="text-xs text-ed-muted">本场尚无可确认的来源值</span>;
  }
  return (
    <dl
      className={[
        "grid min-w-0 divide-x divide-y divide-ed-border border border-ed-border",
        dense ? "grid-cols-2 sm:grid-cols-3 xl:grid-cols-6" : "grid-cols-2 md:grid-cols-3 xl:grid-cols-6",
      ].join(" ")}
    >
      {columns.map(({ key, label }) => {
        const metric = metricByKey(metrics, key);
        return (
          <div key={key} className="min-w-0 px-3 py-2.5">
            <dt className="truncate text-[11px] text-ed-muted" title={label}>
              {label}
            </dt>
            <dd className="mt-1 truncate font-mono text-base font-semibold tabular-nums text-ed-ink">
              {formatMetric(metric)}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function auditValue(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value.value;
  return value;
}

function hasAuditValue(value) {
  const candidate = auditValue(value);
  return candidate !== null && candidate !== undefined && candidate !== "";
}

function reviewFieldMap(review) {
  return new Map((review?.metricRegistry?.fields || []).map((field) => [field.key, field]));
}

function ReviewAuditTrail({ review }) {
  const fields = reviewFieldMap(review);
  const continuation = Object.entries(review?.continuationAudits || {}).map(([key, audit]) => ({
    key,
    audit,
    type: "continuation",
  }));
  const corrections = Object.entries(review?.legacyCorrectionAudits || {}).map(([key, audit]) => ({
    key,
    audit,
    type: "correction",
  }));
  const entries = [...corrections, ...continuation];
  const currentVersion = review?.currentVersion;

  return (
    <div className="space-y-2 border-t border-ed-border pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ed-muted">
        <span>
          当前版本 {currentVersion?.id ? `v${currentVersion.id}` : "未生成"}
          {currentVersion?.origin ? ` · ${currentVersion.origin}` : ""}
        </span>
        <span>历史版本 {review?.metricVersions?.length || 0} 版</span>
      </div>
      {entries.length ? (
        <div className="grid gap-2 lg:grid-cols-2">
          {entries.map(({ key, audit, type }) => {
            const field = fields.get(key);
            const kind = field?.kind;
            const values = type === "correction"
              ? [
                ["OCR 原值", audit.originalValue],
                ["修正值", audit.correctedValue],
                ["前序值", audit.predecessorValue],
                ["系统计算值", audit.calculatedValue],
              ]
              : [
                ["本场累计值", audit.sourceValue],
                ["前序值", audit.predecessorValue],
                ["系统计算值", audit.calculatedValue],
              ];
            return (
              <article key={`${type}:${key}`} className="border border-ed-border bg-ed-surface px-2.5 py-2">
                <p className="text-xs font-medium text-ed-ink">{field?.label || key}</p>
                <p className="mt-1 break-words text-xs text-ed-muted">
                  {values
                    .filter(([, value]) => hasAuditValue(value))
                    .map(([label, value]) => `${label} ${formatMetric({ kind, value: auditValue(value) })}`)
                    .join(" → ")}
                </p>
              </article>
            );
          })}
        </div>
      ) : (
        <p className="text-xs text-ed-muted">本数据单无修正或接播扣减审计项。</p>
      )}
    </div>
  );
}

function CoverageSummary({ coverage }) {
  const items = Object.entries(coverage || {}).filter(([, value]) => Number(value) > 0);
  if (!items.length) return null;
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-ed-muted" aria-label="数据覆盖状态">
      {items.map(([status, value]) => (
        <span key={status}>
          {COVERAGE_LABELS[status] || status} {value}
        </span>
      ))}
    </div>
  );
}

function SourceSheetEvidence({ sheet, columns }) {
  const [auditState, setAuditState] = useState({ status: "idle", review: null, error: null });
  const continuation = sheet.predecessorLiveSheetId
    ? `接播关系依据：直播数据单 #${sheet.predecessorLiveSheetId}`
    : "独立开播场次";

  async function loadAudit() {
    if (!sheet.sourceSheetId || auditState.status === "loading" || auditState.review) return;
    setAuditState({ status: "loading", review: null, error: null });
    try {
      const response = await fetchComparisonSheetReview(sheet.source, sheet.sourceSheetId);
      setAuditState({ status: "ready", review: response?.data || response, error: null });
    } catch (error) {
      setAuditState({ status: "error", review: null, error: error?.message || "审计读取失败" });
    }
  }

  return (
    <details
      className="group border-t border-ed-border bg-ed-surface-soft/40"
      onToggle={(event) => {
        if (event.currentTarget.open) void loadAudit();
      }}
    >
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ed-focus">
        <span className="min-w-0 font-medium text-ed-ink">
          数据单 {sheet.sourceSheetId ? `#${sheet.sourceSheetId}` : "待生成"}
          <span className="ml-2 font-normal text-ed-muted">{timeRange(sheet.startMinute, sheet.endMinute)}</span>
        </span>
        <span className="flex items-center gap-2 text-xs text-ed-muted">
          <span>{STATUS_LABELS[sheet.status] || sheet.status}</span>
          <span aria-hidden="true" className="transition-transform group-open:rotate-180">⌄</span>
        </span>
      </summary>
      <div className="space-y-2 border-t border-ed-border px-3 py-3">
        <p className="text-xs text-ed-muted">{continuation}</p>
        {sheet.streamerId === null ? (
          <p className="text-xs text-ed-danger">主播身份未确认，未按同名自动合并。</p>
        ) : null}
        <MetricStrip metrics={sheet.metrics} columns={columns} dense />
        {auditState.status === "loading" ? <p className="text-xs text-ed-muted">正在读取来源数据单审计链…</p> : null}
        {auditState.status === "error" ? <p role="alert" className="text-xs text-ed-danger">审计链未能读取：{auditState.error}</p> : null}
        {auditState.review ? <ReviewAuditTrail review={auditState.review} /> : null}
      </div>
    </details>
  );
}

function HostSession({ session, columns }) {
  return (
    <div className="border border-ed-border bg-ed-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ed-border px-3 py-2.5">
        <div className="min-w-0">
          <span className="font-medium text-ed-ink">{session.hostName || "主播未确认"}</span>
          <span className="ml-2 text-xs text-ed-muted">{timeRange(session.startMinute, session.endMinute)}</span>
        </div>
        {session.identityStatus === "identity_unresolved" ? (
          <span className="text-xs text-ed-danger">身份待确认</span>
        ) : null}
      </div>
      <MetricStrip metrics={session.metrics} columns={columns} />
      <div>
        {(session.sheets || []).map((sheet) => (
          <SourceSheetEvidence key={`${sheet.source}-${sheet.sourceSheetId}-${sheet.scheduleEntryId}`} sheet={sheet} columns={columns} />
        ))}
      </div>
    </div>
  );
}

function Chain({ chain, columns }) {
  const topologyUnconfirmed = chain.topologyStatus !== "confirmed";
  return (
    <details className="group border border-ed-border bg-ed-surface" open>
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 px-3 py-3 outline-none focus-visible:ring-2 focus-visible:ring-ed-focus">
        <div className="min-w-0">
          <span className="font-semibold text-ed-ink">{timeRange(chain.startMinute, chain.endMinute)}</span>
          <span className="ml-2 text-xs text-ed-muted">连续开播链 · {chain.hostSessions?.length || 0} 段主播场次</span>
          {topologyUnconfirmed ? (
            <span className="ml-2 text-xs font-medium text-ed-danger">续播关系待确认 · 仅保留证据，不纳入对比</span>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <CoverageSummary coverage={chain.coverage} />
          <span aria-hidden="true" className="text-ed-muted transition-transform group-open:rotate-180">⌄</span>
        </div>
      </summary>
      <div className="space-y-3 border-t border-ed-border p-3">
        <MetricStrip metrics={chain.metrics} columns={columns} />
        <div className="space-y-2">
          {(chain.hostSessions || []).map((session) => (
            <HostSession key={session.hostSessionId} session={session} columns={columns} />
          ))}
        </div>
      </div>
    </details>
  );
}

/**
 * 对比树只渲染后端已按来源计算的结果：账号 → 日期 → 连续开播链 → 主播场次 → 来源数据单。
 * 它不补值、不跨来源合并，也不对指标做评分或解释。
 */
export function LiveChainTreeTable({ data }) {
  const columns = metricColumns(data.source, data.accounts || []);
  return (
    <section aria-label="账号与连续开播链对比" className="space-y-3">
      {(data.accounts || []).map((account) => (
        <section key={`${account.roomId}-${account.accountName}`} className="border border-ed-border bg-ed-surface">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-ed-border px-3 py-3">
            <div>
              <h2 className="font-semibold text-ed-ink">{account.accountName || "未填写账号"}</h2>
              <p className="mt-0.5 text-xs text-ed-muted">{account.roomName || "直播间未确认"}</p>
            </div>
            <span className="text-xs text-ed-muted">按日期展开场次链</span>
          </header>
          <div className="divide-y divide-ed-border">
            {(account.dates || []).map((date) => (
              <section key={date.businessDate} className="p-3">
                <h3 className="mb-2 text-sm font-medium text-ed-ink">{date.businessDate}</h3>
                <div className="space-y-2">
                  {(date.chains || []).map((chain) => (
                    <Chain key={chain.chainId} chain={chain} columns={columns} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </section>
      ))}
    </section>
  );
}

export { formatMetric, timeRange };
