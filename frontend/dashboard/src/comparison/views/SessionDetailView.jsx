import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Card, Text, Title } from "@tremor/react";
import { metricMeta } from "../constants";
import { formatMetric } from "../metrics";
import SummaryBoard from "../components/SummaryBoard";
import AccountSummary from "../components/AccountSummary";
import { ImageDialog } from "@/live-data/components/ImageDialog";
import {
  buildSessionEvidenceState,
  buildSessionSummaryValues,
  readSessionMetric,
} from "../sessionDetailState";

const EXTRA_METRIC_META = {
  netRevenue: { label: "净成交金额", kind: "currency" },
  netRevenueRoi: { label: "净成交 ROI（净成交/消耗）", kind: "multiple" },
  qianchuanTotalPaidAmount: { label: "千川成交金额（整体支付金额）", kind: "currency" },
  qianchuanNetRevenue: { label: "千川净成交金额", kind: "currency" },
  qianchuanNetPaidAmount: { label: "千川净支付金额", kind: "currency" },
  qianchuanSpend: { label: "千川消耗金额", kind: "currency" },
  qianchuanPaymentRoi: { label: "支付 ROI（GMV/消耗）", kind: "multiple" },
  qianchuanNetRevenueRoi: {
    label: "净成交 ROI（净成交/消耗）",
    kind: "multiple",
  },
  qianchuanExposureCount: { label: "千川曝光次数", kind: "counter" },
  qianchuanViewers: { label: "千川观看人数", kind: "counter" },
  qianchuanProductExposure: { label: "商品曝光次数", kind: "counter" },
  qianchuanProductClicks: { label: "商品点击次数", kind: "counter" },
  qianchuanProductClickRate: { label: "商品点击率", kind: "ratio" },
  qianchuanTotalDealOrders: { label: "千川成交订单数", kind: "counter" },
  qianchuanNetDealOrders: { label: "千川净成交订单数", kind: "counter" },
  qianchuanTotalOrderCost: { label: "成交订单成本", kind: "currency" },
  qianchuanNetOrderCost: { label: "净成交订单成本", kind: "currency" },
};

const LIVE_METRICS = [
  { key: "liveRevenue", label: "GMV（直播间成交金额）" },
  { key: "netRevenue", label: "净成交金额" },
  { key: "dealPeople", label: "成交人数" },
  { key: "dealItems", label: "成交件数" },
  { key: "cumulativeViewers", label: "累计观看人数" },
  { key: "exposureCount", label: "曝光次数" },
  { key: "exposureEntryRate", label: "曝光进入率（观看/曝光）" },
  { key: "viewConversionRate", label: "观看成交率（成交人数/观看人数）" },
  { key: "refundAmount", label: "退款金额" },
  { key: "returnRate", label: "退款率（退款/GMV）" },
  { key: "revenuePerThousandViews", label: "千次观看成交金额" },
  { key: "gmvAverageOrderValue", label: "客单价（GMV/成交人数）" },
  { key: "paymentRoi", label: "支付 ROI（GMV/消耗）" },
  { key: "netRevenueRoi", label: "净成交 ROI（净成交/消耗）" },
];

const QIANCHUAN_METRICS = [
  { key: "qianchuanSpend" },
  { key: "qianchuanTotalPaidAmount" },
  { key: "qianchuanNetRevenue" },
  { key: "qianchuanPaymentRoi" },
  { key: "qianchuanNetRevenueRoi" },
  { key: "qianchuanExposureCount" },
  { key: "qianchuanViewers" },
  { key: "qianchuanProductExposure" },
  { key: "qianchuanProductClicks" },
  { key: "qianchuanProductClickRate" },
  { key: "qianchuanTotalDealOrders" },
  { key: "qianchuanNetDealOrders" },
  { key: "qianchuanTotalOrderCost" },
  { key: "qianchuanNetOrderCost" },
];

function pad2(value) {
  return String(value).padStart(2, "0");
}

function formatMinutes(minutes) {
  const value = Number(minutes);
  if (!Number.isFinite(value)) return "—";
  const dayOffset = Math.floor(value / 1440);
  const minuteOfDay = value % 1440;
  const label = `${pad2(Math.floor(minuteOfDay / 60))}:${pad2(minuteOfDay % 60)}`;
  return dayOffset > 0 ? `次日${label}` : label;
}

function formatSheetTimeRange(sheet) {
  if (!sheet) return "—";
  return `${formatMinutes(sheet.startMinute)} - ${formatMinutes(sheet.endMinute)}`;
}


function metaFor(key, overrideLabel) {
  const meta = EXTRA_METRIC_META[key] || metricMeta[key] || { kind: "counter" };
  return {
    label: overrideLabel || meta.label || key,
    kind: meta.kind || "counter",
  };
}

function statusText(status) {
  const map = {
    pending: "待上传",
    processing: "识别中",
    recognized: "已识别",
    confirmed: "已确认",
    completed: "已完成",
    needs_review: "需复核",
    not_started: "未开播",
    waiting_predecessor: "等待接播",
    failed: "识别失败",
  };
  return map[status] || status || "—";
}

function formatOptionalMetric(value, kind) {
  return Number.isFinite(value) ? formatMetric(value, kind) : "—";
}

function MetricSection({ title, description, sheet, metrics, emptyText }) {
  const rows = metrics.map((item) => {
    const meta = metaFor(item.key, item.label);
    return {
      ...meta,
      key: item.key,
      value: readSessionMetric(sheet, item.key),
    };
  });

  const hasValue = rows.some((row) => Number.isFinite(row.value));

  return (
    <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
      <div className="mb-3">
        <Title className="font-serif text-sm md:text-base text-ed-ink">
          {title}
        </Title>
        <Text className="mt-0.5 text-xs text-ed-muted">{description}</Text>
      </div>
      {hasValue ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {rows.map((row) => (
            <div
              key={row.key}
              className="rounded-lg border border-ed-border bg-ed-surface-soft px-3 py-2"
            >
              <div className="truncate text-[11px] text-ed-muted" title={row.label}>
                {row.label}
              </div>
              <div className="mt-1 font-mono text-sm font-semibold text-ed-ink">
                {formatOptionalMetric(row.value, row.kind)}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-ed-border bg-ed-surface-soft px-4 py-6 text-sm text-ed-muted">
          {emptyText}
        </div>
      )}
    </Card>
  );
}

function InfoItem({ label, value }) {
  return (
    <div className="rounded-lg border border-ed-border bg-ed-surface-soft px-3 py-2">
      <div className="text-[11px] text-ed-muted">{label}</div>
      <div className="mt-1 truncate text-sm font-medium text-ed-ink" title={String(value || "—")}>
        {value || "—"}
      </div>
    </div>
  );
}

export default function SessionDetailView({ data }) {
  const liveSheet = data?.liveSheet || {};
  const qianchuanSheet = data?.qianchuanSheet || null;
  const materialSheets = data?.materialSheets || [];
  const evidenceState = buildSessionEvidenceState(data);
  const materialLoaderConnected = evidenceState.materials.loaderConnected;
  const evidenceErrors = {
    ...(data?.evidenceErrors || {}),
    qianchuan: evidenceState.qianchuan.error,
  };
  const snapshotId = evidenceState.snapshotId;
  const [imageOpen, setImageOpen] = useState(false);
  const [thumbnailError, setThumbnailError] = useState(false);
  useEffect(() => {
    setThumbnailError(false);
  }, [snapshotId]);
  const {
    liveRevenue,
    qianchuanSpend,
    paymentRoi,
    returnRate,
    dealPeople,
    cumulativeViewers,
  } = buildSessionSummaryValues(liveSheet, qianchuanSheet);

  return (
    <div className="space-y-4">
      <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
        <div className="mb-3 flex flex-col gap-1 md:flex-row md:items-end md:justify-between">
          <div>
            <Title className="font-serif text-base md:text-lg text-ed-ink">
              {liveSheet.hostName || "未命名主播"} · 单场直播详情
            </Title>
            <Text className="mt-0.5 text-xs text-ed-muted">
              场次身份先于汇总和证据展示，便于复核时确认账号与时段。
            </Text>
          </div>
          <span
            className={[
              "inline-flex w-fit rounded-full px-2 py-1 text-xs font-medium",
              liveSheet.status === "confirmed"
                ? "bg-ed-success-soft text-ed-success"
                : liveSheet.status === "failed"
                  ? "bg-ed-danger-soft text-ed-danger"
                  : "bg-ed-warning-soft text-ed-warning",
            ].join(" ")}
          >
            {statusText(liveSheet.status)}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
          <InfoItem label="开播日期" value={liveSheet.businessDate} />
          <InfoItem label="直播时段" value={formatSheetTimeRange(liveSheet)} />
          <InfoItem label="直播间" value={liveSheet.roomName} />
          <InfoItem label="主播" value={liveSheet.hostName} />
          <InfoItem label="直播账号" value={liveSheet.accountName} />
          <InfoItem label="直播运营" value={liveSheet.operatorName} />
          <InfoItem label="产品" value={liveSheet.productName || "未填写"} />
          <InfoItem
            label="关联直播数据单"
            value={liveSheet.id ? `#${liveSheet.id}` : "未关联"}
          />
          <InfoItem
            label="关联千川数据单"
            value={
              evidenceErrors.qianchuan
                ? "读取失败"
                : qianchuanSheet?.id
                  ? `#${qianchuanSheet.id}`
                  : "未关联"
            }
          />
        </div>
      </Card>

      <SummaryBoard
        title="单场汇总"
        description="保留直播与千川原始证据，只在这里集中展示本场最常用的经营结果。"
        context={`${liveSheet.roomName || "未填写直播间"} · ${formatSheetTimeRange(liveSheet)}`}
        overall={
          <AccountSummary
            account={liveSheet.accountName || liveSheet.hostName || "本场直播"}
            caption={`${statusText(liveSheet.status)} · 1 场`}
            variant="session"
            primaryLabel="整体支付金额 / 千川消耗"
            primaryValue={
              <>
                <span>{formatOptionalMetric(liveRevenue, "currency")}</span>
                <span className="text-ed-muted">/</span>
                <span>{formatOptionalMetric(qianchuanSpend, "currency")}</span>
              </>
            }
            metrics={[
              {
                key: "payment-roi",
                label: "支付 ROI",
                value: formatOptionalMetric(paymentRoi, "multiple"),
              },
              {
                key: "return-rate",
                label: "退款率",
                value: formatOptionalMetric(returnRate, "ratio"),
                tone: Number.isFinite(returnRate) && returnRate >= 0.3 ? "danger" : undefined,
              },
              {
                key: "deal-people",
                label: "成交人数",
                value: formatOptionalMetric(dealPeople, "counter"),
              },
              {
                key: "viewers",
                label: "累计观看",
                value: formatOptionalMetric(cumulativeViewers, "counter"),
              },
            ]}
          />
        }
      />

      <MetricSection
        title="直播数据"
        description="来自直播数据单，含 OCR 识别、接播扣减、人工修正后的可用指标"
        sheet={liveSheet}
        metrics={LIVE_METRICS}
        emptyText="这场直播还没有可展示的直播指标。"
      />

      {evidenceErrors.qianchuan ? (
        <div
          className="rounded-lg border border-ed-danger/40 bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger"
          role="status"
        >
          千川证据读取失败：{evidenceErrors.qianchuan}。直播数据与截图证据仍可继续复核。
        </div>
      ) : null}
      <MetricSection
        title="千川数据"
        description="来自同一场直播关联的千川数据单，重点看消耗、ROI、商品曝光点击和订单成本"
        sheet={qianchuanSheet}
        metrics={QIANCHUAN_METRICS}
        emptyText="这场直播暂时没有关联的千川数据单。"
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
          <div className="mb-3">
            <Title className="font-serif text-sm md:text-base text-ed-ink">
              原始截图证据
            </Title>
            <Text className="mt-0.5 text-xs text-ed-muted">
              当前直播数据单保存的中控截图，可放大核对 OCR 与人工修正。
            </Text>
          </div>
          {snapshotId && !thumbnailError ? (
            <button
              type="button"
              className="group w-full overflow-hidden rounded-lg border border-ed-border bg-ed-surface-soft text-left focus:outline-none focus:ring-2 focus:ring-ed-accent"
              onClick={() => setImageOpen(true)}
              aria-label="放大查看当前数据单中控截图"
            >
              <img
                src={`/api/snapshots/${snapshotId}/image`}
                alt={`${liveSheet.hostName || "本场直播"}的中控截图缩略图`}
                className="aspect-video w-full object-contain transition-opacity group-hover:opacity-90"
                onError={() => setThumbnailError(true)}
              />
              <span className="block border-t border-ed-border px-3 py-2 text-xs font-medium text-ed-ink">
                查看原图
              </span>
            </button>
          ) : (
            <div className="rounded-lg border border-dashed border-ed-border bg-ed-surface-soft px-4 py-5 text-sm text-ed-muted">
              <p>{thumbnailError ? "截图读取失败，请回到数据单重试。" : "本场尚未关联中控截图。"}</p>
              <Link
                to="/live-data"
                className="mt-3 inline-flex font-medium text-ed-accent hover:underline"
              >
                前往直播数据单
              </Link>
            </div>
          )}
        </Card>

        <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
          <div className="mb-3">
            <Title className="font-serif text-sm md:text-base text-ed-ink">
              千川素材数据（待接入）
            </Title>
            <Text className="mt-0.5 text-xs text-ed-muted">
              素材证据由现有素材模块维护，不在单场 loader 中伪造记录。
            </Text>
          </div>
          <div className="rounded-lg border border-dashed border-ed-border bg-ed-surface-soft px-4 py-5 text-sm text-ed-muted">
            <p>
              {materialLoaderConnected
                ? `当前返回 ${materialSheets.length} 条素材记录。`
                : "素材数据未接入本 loader。"}
            </p>
            <Link
              to="/qianchuan-materials"
              className="mt-3 inline-flex font-medium text-ed-accent hover:underline"
            >
              打开素材数据模块
            </Link>
          </div>
        </Card>
      </div>

      <ImageDialog
        isOpen={imageOpen}
        onClose={() => setImageOpen(false)}
        snapshotId={snapshotId}
      />
    </div>
  );
}
