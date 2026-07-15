import { useCallback, useEffect, useMemo, useState } from "react";
import DateRangeFilter, {
  buildDateRangeParams,
  getDefaultDateRangeParams,
} from "@/comparison/components/DateRangeFilter";
import { resolveDateRange } from "@/comparison/dataLoaders";
import { Layout } from "@/components/Layout";
import { QianchuanModuleTabs } from "@/components/QianchuanModuleTabs";
import {
  FilterSelect,
  GranularitySelect,
  MaterialsLedgerStrip,
  MetricCell,
  MetricSelect,
  SegmentedControl,
  StatusBanner,
} from "@/qianchuan-data/components/QianchuanMaterialsControls";
import { TrendComparisonChart } from "@/qianchuan-data/components/QianchuanMaterialsChart";
import {
  AssetDetailTable,
  AssetTable,
} from "@/qianchuan-data/components/QianchuanMaterialsTables";
import { Button, Card } from "@tremor/react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Film,
  Loader2,
  MonitorPlay,
  RefreshCcw,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  DETAIL_GRANULARITY_OPTIONS,
  METRIC_OPTIONS,
  TAB_OPTIONS,
  TREND_GRANULARITY_OPTIONS,
  assetTypeLabel,
  buildDetailRows,
  buildTrendRows,
  formatCurrency,
  formatDateTime,
  formatNumber,
  formatPercent,
  formatRatio,
  summarizeAssets,
} from "@/qianchuan-data/lib/materials";
import { useQianchuanMaterialsAnalysis } from "@/qianchuan-data/hooks/useMaterialsAnalysis";
import { useQianchuanMaterialDetail } from "@/qianchuan-data/hooks/useMaterialDetail";

export function QianchuanMaterialsView() {
  const navigate = useNavigate();
  const [dateParams, setDateParams] = useState(() => getDefaultDateRangeParams());
  const { startDate: fromDate, endDate: toDate } = useMemo(
    () => resolveDateRange(dateParams),
    [dateParams]
  );
  const [tabType, setTabType] = useState("all");
  const [assetLayer, setAssetLayer] = useState("video");
  const [trendGranularity, setTrendGranularity] = useState("30m");
  const [leftMetric, setLeftMetric] = useState("spend");
  const [rightMetric, setRightMetric] = useState("payRoi");
  const {
    analysis,
    loading,
    error,
    notice,
    refresh,
    roomOptions,
    accountOptions,
    selectedRoom,
    setSelectedRoom,
    selectedAccount,
    setSelectedAccount,
  } = useQianchuanMaterialsAnalysis({ fromDate, toDate, tabType });

  const liveRoomSummary = useMemo(
    () => summarizeAssets(analysis.liveRoomAssets),
    [analysis.liveRoomAssets]
  );
  const videoSummary = useMemo(
    () => summarizeAssets(analysis.videoAssets),
    [analysis.videoAssets]
  );
  const aigcSummary = useMemo(
    () => summarizeAssets(analysis.aigcAssets),
    [analysis.aigcAssets]
  );
  const chartData = useMemo(
    () => buildTrendRows(analysis.trendPoints, trendGranularity),
    [analysis.trendPoints, trendGranularity]
  );
  const leftMetricOption =
    METRIC_OPTIONS.find((option) => option.value === leftMetric) ||
    METRIC_OPTIONS[0];
  const rightMetricOption =
    METRIC_OPTIONS.find((option) => option.value === rightMetric) ||
    METRIC_OPTIONS[1];
  const trendGranularityOption =
    TREND_GRANULARITY_OPTIONS.find((option) => option.value === trendGranularity) ||
    TREND_GRANULARITY_OPTIONS[0];
  const scopeLabel = useMemo(
    () =>
      [
        selectedRoom || "未选择直播间",
        selectedAccount || "未选择账号",
        TAB_OPTIONS.find((option) => option.value === tabType)?.label || "整体",
      ].join(" · "),
    [selectedRoom, selectedAccount, tabType]
  );
  const ledgerMetrics = useMemo(
    () => [
      {
        key: "spend",
        label: "最新累计消耗",
        value: formatCurrency(analysis.summary.totalSpend),
      },
      {
        key: "revenue",
        label: "最新累计成交",
        value: formatCurrency(analysis.summary.totalRevenue),
      },
      {
        key: "roi",
        label: "支付 ROI",
        value: formatRatio(analysis.summary.payRoi),
      },
      {
        key: "assets",
        label: "资产总数",
        value: `${analysis.summary.totalAssets || 0} 个`,
        subValue: `画面 ${analysis.summary.liveRoomAssets || 0} · 素材 ${
          (analysis.summary.videoAssets || 0) +
          (analysis.summary.aigcAssets || 0)
        }`,
      },
      {
        key: "effective",
        label: "有效资产",
        value: `${analysis.summary.effectiveAssets || 0} 个`,
        subValue: "区间有成交或订单",
      },
      {
        key: "waste",
        label: "空耗资产",
        value: `${analysis.summary.wasteAssets || 0} 个`,
        subValue: "区间有消耗无成交",
      },
      {
        key: "captured",
        label: "最近抓取",
        value: formatDateTime(analysis.summary.lastCapturedAt),
        subValue: scopeLabel,
      },
    ],
    [analysis.summary, scopeLabel]
  );
  const layerRows = useMemo(
    () => [
      {
        key: "live_room",
        label: "直播间画面",
        description: "账号级页面资产，无素材 ID",
        icon: MonitorPlay,
        assetCount: analysis.summary.liveRoomAssets || 0,
        summary: liveRoomSummary,
      },
      {
        key: "video",
        label: "视频素材",
        description: "视频素材明细，可追踪到素材 ID",
        icon: Film,
        assetCount: analysis.summary.videoAssets || 0,
        summary: videoSummary,
      },
      {
        key: "aigc",
        label: "AIGC素材",
        description: "可选采集层，没有数据时不影响整体判断",
        icon: Sparkles,
        assetCount: analysis.summary.aigcAssets || 0,
        summary: aigcSummary,
      },
    ],
    [aigcSummary, analysis.summary, liveRoomSummary, videoSummary]
  );
  const assetLayerOptions = useMemo(() => {
    if (tabType === "video") return [{ value: "video", label: "视频素材" }];
    if (tabType === "aigc") return [{ value: "aigc", label: "AIGC素材" }];
    if (tabType === "live_room") return [];
    return [
      { value: "video", label: "视频素材" },
      { value: "aigc", label: "AIGC素材" },
    ];
  }, [tabType]);
  const activeAssetLayer = assetLayerOptions.some(
    (option) => option.value === assetLayer
  )
    ? assetLayer
    : assetLayerOptions[0]?.value || "video";
  const activeAssetList =
    activeAssetLayer === "aigc" ? analysis.aigcAssets : analysis.videoAssets;
  const activeAssetLabel =
    activeAssetLayer === "aigc" ? "AIGC素材" : "视频素材";
  const hasAnalysisData = Boolean(
    analysis.liveRoomAssets.length ||
      analysis.videoAssets.length ||
      analysis.aigcAssets.length ||
      analysis.trendPoints.length
  );


  useEffect(() => {
    if (
      assetLayerOptions.length &&
      !assetLayerOptions.some((option) => option.value === assetLayer)
    ) {
      setAssetLayer(assetLayerOptions[0].value);
    }
  }, [assetLayer, assetLayerOptions]);

  const openAssetDetail = useCallback(
    (asset) => {
      if (!asset?.assetKey) return;
      const params = new URLSearchParams({
        assetKey: asset.assetKey,
        tabType: asset.tabType || asset.assetType || "video",
        roomName: asset.roomName || selectedRoom || "",
        accountName: asset.accountName || selectedAccount || "",
        dateRangeType: dateParams.dateRangeType,
        date: dateParams.date,
        startDate: dateParams.startDate,
        endDate: dateParams.endDate,
        fromDate,
        toDate,
      });
      navigate({
        pathname:
          asset.assetType === "live_room"
            ? "/qianchuan-materials/live-room"
            : "/qianchuan-materials/material",
        search: params.toString(),
      });
    },
    [dateParams, fromDate, navigate, selectedAccount, selectedRoom, toDate]
  );

  return (
    <Layout>
      <div
        aria-busy={loading}
        className="mx-auto flex max-w-7xl flex-col gap-4 md:gap-5"
      >
        <header className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase text-ed-muted">
              直播模块 · 素材数据
            </p>
            <h1 className="mt-1 text-xl font-bold text-ed-ink md:text-2xl">
              素材数据
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-ed-ink-soft">
              判断千川素材资产池是否健康：钱花在哪一层、哪些素材有效、哪些素材空耗。直播间画面和 AIGC 按账号级汇总看，视频进入素材明细。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              icon={RefreshCcw}
              loading={loading}
              onClick={() => refresh()}
            >
              刷新
            </Button>
          </div>
        </header>

        <QianchuanModuleTabs />

        <DateRangeFilter params={dateParams} onChange={setDateParams} />

        <Card className="border border-ed-border bg-ed-surface p-3 shadow-sm">
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-1 gap-2 lg:grid-cols-[1fr_1fr_1.2fr]">
              <FilterSelect
                label="直播间"
                value={selectedRoom}
                onChange={(value) => {
                  setSelectedRoom(value);
                  setSelectedAccount("");
                }}
                options={roomOptions}
              />
              <FilterSelect
                label="抖音号 / 账号"
                value={selectedAccount}
                onChange={setSelectedAccount}
                options={accountOptions}
              />
              <SegmentedControl
                label="数据层"
                value={tabType}
                onChange={setTabType}
                options={TAB_OPTIONS}
              />
            </div>
          </div>
        </Card>

        {error && (
          <StatusBanner tone="error" icon={AlertTriangle}>
            {error}
          </StatusBanner>
        )}
        {notice && (
          <StatusBanner tone="success" icon={CheckCircle2}>
            {notice}
          </StatusBanner>
        )}
        {loading && hasAnalysisData ? (
          <StatusBanner tone="info" icon={RefreshCcw} role="status">
            正在刷新导入结果，当前宽表和 30 分钟明细保持可用。
          </StatusBanner>
        ) : null}

        <MaterialsLedgerStrip metrics={ledgerMetrics} />

        <MaterialAssetSection
          tabType={tabType}
          assetLayer={activeAssetLayer}
          assetLayerOptions={assetLayerOptions}
          onAssetLayerChange={setAssetLayer}
          activeAssetLabel={activeAssetLabel}
          assets={activeAssetList}
          loading={loading && !hasAnalysisData}
          onOpen={openAssetDetail}
          onEmptyAction={refresh}
        />

        <LayerSummaryTable
          rows={layerRows}
          loading={loading && !hasAnalysisData}
          onFocusLayer={setTabType}
        />

        <section className="grid grid-cols-1 gap-4 xl:grid-cols-[1.45fr_0.75fr]">
          <Card className="border border-ed-border bg-ed-surface p-4 shadow-sm">
            <div className="mb-3 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-ed-primary" />
                <div>
                  <h2 className="text-sm font-semibold text-ed-ink">
                    区间趋势
                  </h2>
                  <p className="mt-0.5 text-xs text-ed-ink-soft">
                    横坐标为抓取时间；展示每个区间新增表现，不展示页面原始累计值。
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <GranularitySelect
                  value={trendGranularity}
                  onChange={setTrendGranularity}
                  options={TREND_GRANULARITY_OPTIONS}
                />
                <MetricSelect
                  value={leftMetric}
                  onChange={setLeftMetric}
                  options={METRIC_OPTIONS}
                  colorClass="bg-ed-info"
                  ariaLabel="左轴趋势指标"
                />
                <MetricSelect
                  value={rightMetric}
                  onChange={setRightMetric}
                  options={METRIC_OPTIONS}
                  colorClass="bg-ed-success"
                  ariaLabel="右轴趋势指标"
                />
              </div>
            </div>
            {loading && !hasAnalysisData ? (
              <LoadingBlock label="正在读取素材趋势..." />
            ) : chartData.length ? (
              <TrendComparisonChart
                data={chartData}
                leftMetric={leftMetricOption}
                rightMetric={rightMetricOption}
                granularityLabel={trendGranularityOption.label}
              />
            ) : (
              <EmptyBlock
                title="暂无素材趋势"
                description="请保持对应千川素材页执行器在线，等下一次整点/半点抓取后再查看。"
                actionLabel="刷新导入结果"
                onAction={refresh}
              />
            )}
          </Card>

          <Card className="border border-ed-border bg-ed-surface p-4 shadow-sm">
            <AnalysisFocusPanel
              scopeLabel={scopeLabel}
              summary={analysis.summary}
              videoSummary={videoSummary}
              aigcSummary={aigcSummary}
            />
          </Card>
        </section>

      </div>
    </Layout>
  );
}

export function QianchuanMaterialDetailView() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const assetType =
    searchParams.get("tabType") ||
    (location.pathname.includes("live-room") ? "live_room" : "video");
  const assetKey = searchParams.get("assetKey") || "";
  const roomName = searchParams.get("roomName") || "";
  const accountName = searchParams.get("accountName") || "";
  const [dateParams, setDateParams] = useState(() =>
    buildDateRangeParams(searchParams)
  );
  const { startDate: fromDate, endDate: toDate } = useMemo(
    () => resolveDateRange(dateParams),
    [dateParams]
  );
  const [granularity, setGranularity] = useState("30m");
  const [leftMetric, setLeftMetric] = useState("spend");
  const [rightMetric, setRightMetric] = useState("payRoi");
  const {
    asset,
    loading,
    error,
    refresh: refreshAsset,
  } = useQianchuanMaterialDetail({
    assetKey,
    assetType,
    roomName,
    accountName,
    fromDate,
    toDate,
  });

  const detailRows = useMemo(
    () => buildDetailRows(asset?.history || [], granularity),
    [asset, granularity]
  );
  const latest = asset?.latest || {};
  const leftMetricOption =
    METRIC_OPTIONS.find((option) => option.value === leftMetric) ||
    METRIC_OPTIONS[0];
  const rightMetricOption =
    METRIC_OPTIONS.find((option) => option.value === rightMetric) ||
    METRIC_OPTIONS[1];
  const granularityOption =
    DETAIL_GRANULARITY_OPTIONS.find((option) => option.value === granularity) ||
    DETAIL_GRANULARITY_OPTIONS[0];
  const isLiveRoom = assetType === "live_room";
  const currentAssetLabel = assetTypeLabel(assetType);
  const title = `${currentAssetLabel}详情`;
  const assetTitle = isLiveRoom ? "直播间画面" : asset?.title || currentAssetLabel;

  function handleDateChange(nextParams) {
    setDateParams(nextParams);
    const nextSearch = new URLSearchParams(searchParams);
    const range = resolveDateRange(nextParams);
    for (const key of ["dateRangeType", "date", "startDate", "endDate"]) {
      nextSearch.set(key, nextParams[key] || "");
    }
    nextSearch.set("fromDate", range.startDate);
    nextSearch.set("toDate", range.endDate);
    setSearchParams(nextSearch, { replace: true });
  }

  return (
    <Layout>
      <div
        aria-busy={loading}
        className="mx-auto flex max-w-7xl flex-col gap-4 md:gap-5"
      >
        <header className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase text-ed-muted">
              直播模块 · 素材数据 · {title}
            </p>
            <h1 className="mt-1 text-xl font-bold text-ed-ink md:text-2xl">
              {asset ? assetTitle : title}
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-ed-ink-soft">
              {roomName || asset?.roomName || "-"} ·{" "}
              {accountName || asset?.accountName || "-"}
              {asset?.materialId ? ` · 素材ID ${asset.materialId}` : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              icon={ArrowLeft}
              onClick={() => navigate("/qianchuan-materials")}
            >
              返回素材数据
            </Button>
            <Button
              variant="secondary"
              icon={RefreshCcw}
              loading={loading}
              onClick={refreshAsset}
            >
              刷新
            </Button>
          </div>
        </header>

        <DateRangeFilter params={dateParams} onChange={handleDateChange} />

        {error && (
          <StatusBanner tone="error" icon={AlertTriangle}>
            {error}
          </StatusBanner>
        )}
        {loading && asset ? (
          <StatusBanner tone="info" icon={RefreshCcw} role="status">
            正在刷新导入结果，当前资产明细保持可用。
          </StatusBanner>
        ) : null}

        {loading && !asset ? (
          <Card className="border border-ed-border bg-ed-surface p-4 shadow-sm">
            <LoadingBlock label="正在读取千川详情..." />
          </Card>
        ) : !asset ? (
          <EmptyBlock
            title="未找到对应详情"
            description="请从素材数据列表进入详情，或检查当前日期范围内是否已经抓取过这条资产。"
            actionLabel="刷新导入结果"
            onAction={refreshAsset}
          />
        ) : (
          <>
            <section className="grid grid-cols-2 gap-2 lg:grid-cols-6">
              <MetricCell label="最新累计消耗" value={formatCurrency(latest.spend)} />
              <MetricCell label="最新累计成交" value={formatCurrency(latest.revenue)} />
              <MetricCell label="最新累计 ROI" value={formatRatio(latest.payRoi)} />
              <MetricCell label="成交订单" value={formatNumber(latest.orders)} />
              <MetricCell label="展现 / 点击" value={`${formatNumber(latest.impressions)} / ${formatNumber(latest.clicks)}`} />
              <MetricCell
                label="最近抓取"
                value={formatDateTime(latest.capturedAt)}
                subValue={`${asset.captureCount || 0} 次抓取`}
              />
            </section>

            <Card className="border border-ed-border bg-ed-surface p-4 shadow-sm">
              <div className="mb-3 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                <div className="flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-ed-primary" />
                  <div>
                    <h2 className="text-sm font-semibold text-ed-ink">
                      区间趋势
                    </h2>
                    <p className="mt-0.5 text-xs text-ed-ink-soft">
                      按每30分钟、每60分钟或每日汇总区间数据，折线展示当前资产的新增表现。
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <GranularitySelect
                    value={granularity}
                    onChange={setGranularity}
                    options={DETAIL_GRANULARITY_OPTIONS}
                  />
                  <MetricSelect
                    value={leftMetric}
                    onChange={setLeftMetric}
                    options={METRIC_OPTIONS}
                    colorClass="bg-ed-info"
                    ariaLabel="左轴详情趋势指标"
                  />
                  <MetricSelect
                    value={rightMetric}
                    onChange={setRightMetric}
                    options={METRIC_OPTIONS}
                    colorClass="bg-ed-success"
                    ariaLabel="右轴详情趋势指标"
                  />
                </div>
              </div>
              {detailRows.length ? (
                <TrendComparisonChart
                  data={detailRows}
                  leftMetric={leftMetricOption}
                  rightMetric={rightMetricOption}
                  granularityLabel={granularityOption.label}
                  showBreakdown={false}
                />
              ) : (
                <EmptyBlock
                  title="暂无趋势数据"
                  description="当前资产还没有可汇总的抓取区间。"
                  compact
                  actionLabel="刷新导入结果"
                  onAction={refreshAsset}
                />
              )}
            </Card>

            <AssetDetailTable
              assetType={assetType}
              detailRows={detailRows}
              granularityLabel={granularityOption.label}
              onEmptyAction={refreshAsset}
            />
          </>
        )}
      </div>
    </Layout>
  );
}

function LayerSummaryTable({ rows, loading, onFocusLayer }) {
  const totalSpend = rows.reduce(
    (sum, row) => sum + (Number(row.summary?.totalSpend) || 0),
    0
  );
  const totalRevenue = rows.reduce(
    (sum, row) => sum + (Number(row.summary?.totalRevenue) || 0),
    0
  );

  return (
    <Card className="border border-ed-border bg-ed-surface p-0 shadow-sm">
      <div className="flex flex-col gap-2 border-b border-ed-border px-4 py-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-ed-ink">分层总览</h2>
          <p className="mt-1 text-xs text-ed-ink-soft">
            三行对应千川素材页三个 tab 汇总；直播间画面和 AIGC 是账号级汇总资产，视频才有素材明细。
          </p>
        </div>
        <span className="text-xs text-ed-muted">用于判断钱主要花在哪一层</span>
      </div>
      {loading ? (
        <div className="p-4">
          <LoadingBlock label="正在读取分层数据..." compact />
        </div>
      ) : rows.length ? (
        <div className="overflow-x-auto">
          <table className="min-w-[980px] w-full text-sm">
            <thead className="bg-ed-surface-soft text-xs text-ed-muted">
              <tr>
                <th className="px-4 py-3 text-left font-medium">数据层</th>
                <th className="px-3 py-3 text-right font-medium">资产数</th>
                <th className="px-3 py-3 text-right font-medium">消耗</th>
                <th className="px-3 py-3 text-right font-medium">消耗占比</th>
                <th className="px-3 py-3 text-right font-medium">成交金额</th>
                <th className="px-3 py-3 text-right font-medium">成交金额占比</th>
                <th className="px-3 py-3 text-right font-medium">支付 ROI</th>
                <th className="px-3 py-3 text-right font-medium">展现 / 点击率</th>
                <th className="px-3 py-3 text-right font-medium">状态</th>
                <th className="px-4 py-3 text-center font-medium">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ed-border">
              {rows.map((row) => {
                const Icon = row.icon;
                const summary = row.summary || {};
                const spend = Number(summary.totalSpend) || 0;
                const revenue = Number(summary.totalRevenue) || 0;
                const clickRate =
                  Number(summary.totalImpressions) > 0
                    ? (Number(summary.totalClicks) || 0) /
                        Number(summary.totalImpressions) *
                      100
                    : null;
                return (
                  <tr key={row.key} className="hover:bg-ed-surface-soft/70">
                    <td className="px-4 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-ed-info-soft text-ed-primary">
                          <Icon className="h-4 w-4" />
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-ed-ink">
                            {row.label}
                          </span>
                          <span className="mt-0.5 block truncate text-xs text-ed-ink-soft">
                            {row.description}
                          </span>
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right font-medium text-ed-ink">
                      {formatNumber(row.assetCount || summary.totalAssets || 0)}
                    </td>
                    <td className="px-3 py-3 text-right font-medium text-ed-ink">
                      {formatCurrency(spend)}
                    </td>
                    <td className="px-3 py-3 text-right text-ed-ink-soft">
                      {formatPercent(totalSpend > 0 ? spend / totalSpend * 100 : null)}
                    </td>
                    <td className="px-3 py-3 text-right font-medium text-ed-ink">
                      {formatCurrency(revenue)}
                    </td>
                    <td className="px-3 py-3 text-right text-ed-ink-soft">
                      {formatPercent(
                        totalRevenue > 0 ? revenue / totalRevenue * 100 : null
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-medium text-ed-ink">
                      {formatRatio(summary.payRoi)}
                    </td>
                    <td className="px-3 py-3 text-right text-ed-ink">
                      <div>{formatNumber(summary.totalImpressions)}</div>
                      <div className="mt-0.5 text-xs text-ed-muted">
                        点击率 {formatPercent(clickRate)}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right text-xs text-ed-ink-soft">
                      <span className="whitespace-nowrap">
                        有效 {summary.effectiveAssets || 0} · 空耗{" "}
                        {summary.wasteAssets || 0} · 观察{" "}
                        {summary.watchAssets || 0}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <button
                        type="button"
                        className="rounded-md px-2 py-1 text-xs font-medium text-ed-primary hover:bg-ed-info-soft"
                        onClick={() => onFocusLayer(row.key)}
                      >
                        聚焦
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="px-4 py-8">
          <EmptyBlock
            title="当前范围没有分层数据"
            description="确认插件页面采集执行器在线，并选择有数据的日期、直播间或账号。"
            compact
          />
        </div>
      )}
    </Card>
  );
}

function AnalysisFocusPanel({ scopeLabel, summary, videoSummary, aigcSummary }) {
  const layerCandidates = [
    {
      label: "直播间画面",
      spend: Number(summary.liveRoomSpend) || 0,
      revenue: Number(summary.liveRoomRevenue) || 0,
    },
    {
      label: "视频素材",
      spend: Number(summary.videoSpend || videoSummary.totalSpend) || 0,
      revenue: Number(summary.videoRevenue || videoSummary.totalRevenue) || 0,
    },
    {
      label: "AIGC素材",
      spend: Number(summary.aigcSpend || aigcSummary.totalSpend) || 0,
      revenue: Number(summary.aigcRevenue || aigcSummary.totalRevenue) || 0,
    },
  ];
  const topSpendLayer =
    [...layerCandidates].sort((left, right) => right.spend - left.spend)[0] ||
    layerCandidates[0];
  const totalSpend = Number(summary.totalSpend) || 0;
  const topSpendShare =
    totalSpend > 0 ? topSpendLayer.spend / totalSpend * 100 : null;
  const materialAssets =
    (Number(summary.videoAssets) || 0) + (Number(summary.aigcAssets) || 0);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <AlertTriangle className="h-4 w-4 text-ed-warning" />
        <div>
          <h2 className="text-sm font-semibold text-ed-ink">当前判断</h2>
          <p className="mt-0.5 text-xs text-ed-ink-soft">
            这里给运营看结论，细节再下钻到素材表。
          </p>
        </div>
      </div>
      <InsightLine
        label="当前范围"
        value={scopeLabel}
        description="所有图表和表格都只看这个直播间、账号和日期范围。"
      />
      <InsightLine
        label="花费集中"
        value={`${topSpendLayer.label} · ${formatPercent(topSpendShare)}`}
        description={`消耗 ${formatCurrency(topSpendLayer.spend)}，成交 ${formatCurrency(
          topSpendLayer.revenue
        )}。`}
      />
      <InsightLine
        label="素材状态"
        value={`有效 ${summary.effectiveAssets || 0} / 空耗 ${
          summary.wasteAssets || 0
        }`}
        description={`共 ${summary.totalAssets || 0} 个资产，其中可追踪素材 ${materialAssets} 个。`}
      />
      <InsightLine
        label="最近抓取"
        value={formatDateTime(summary.lastCapturedAt)}
        description="如果时间不是最新，先检查插件执行器是否在线。"
      />
    </div>
  );
}

function MaterialAssetSection({
  tabType,
  assetLayer,
  assetLayerOptions,
  onAssetLayerChange,
  activeAssetLabel,
  assets,
  loading,
  onOpen,
  onEmptyAction,
}) {
  if (tabType === "live_room") {
    return (
      <Card className="border border-ed-border bg-ed-surface p-4 shadow-sm">
        <EmptyBlock
          title="直播间画面不进入素材明细"
          description="直播间画面和 AIGC 没有素材 ID，它们是账号级汇总资产。请在分层总览和区间趋势里看它们的表现。"
          compact
        />
      </Card>
    );
  }
  const isAigcLayer = assetLayer === "aigc";
  const tableTitle = isAigcLayer ? "AIGC汇总资产" : `${activeAssetLabel}明细`;
  const tableDescription = isAigcLayer
    ? "按直播间和账号聚合 AIGC tab 汇总行；父行是最新累计，展开后是相邻两次抓取的区间变化。"
    : "按素材 ID 聚合，默认按消耗排序；字段可在表格右上角自行隐藏、固定和拖动排序。";

  return (
    <Card className="border border-ed-border bg-ed-surface p-4 shadow-sm">
      <div className="mb-3 flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-ed-ink">素材资产表</h2>
          <p className="mt-1 text-xs text-ed-ink-soft">
            父行显示最新累计；展开后查看每个抓取点相对上一次采集的区间变化。
          </p>
        </div>
        {assetLayerOptions.length > 1 && (
          <SegmentedControl
            label="明细层"
            value={assetLayer}
            onChange={onAssetLayerChange}
            options={assetLayerOptions}
          />
        )}
      </div>
      {loading ? (
        <LoadingBlock label="正在读取素材明细..." compact />
      ) : (
        <AssetTable
          title={tableTitle}
          description={tableDescription}
          assets={assets}
          emptyText={`当前范围还没有${activeAssetLabel}数据。`}
          onOpen={onOpen}
          onEmptyAction={onEmptyAction}
          emptyActionLabel="刷新导入结果"
          showMaterialId
        />
      )}
    </Card>
  );
}

function LoadingBlock({ label, compact = false }) {
  return (
    <div
      className={`flex items-center justify-center gap-2 rounded-lg border border-dashed border-ed-border bg-ed-surface-soft text-sm text-ed-muted ${
        compact ? "h-28" : "h-72"
      }`}
    >
      <Loader2 className="h-4 w-4 animate-spin" />
      {label}
    </div>
  );
}

function EmptyBlock({
  title,
  description,
  compact = false,
  actionLabel,
  onAction,
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-lg border border-dashed border-ed-border bg-ed-surface-soft px-6 text-center ${
        compact ? "min-h-28 py-6" : "h-72"
      }`}
    >
      <Film className="mb-3 h-6 w-6 text-ed-muted" />
      <div className="text-sm font-semibold text-ed-ink">{title}</div>
      <div className="mt-1 max-w-md text-sm leading-6 text-ed-ink-soft">
        {description}
      </div>
      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-md border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink hover:bg-ed-surface-soft"
        >
          <RefreshCcw className="h-4 w-4" />
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}

function InsightLine({ label, value, description }) {
  return (
    <div className="rounded-lg bg-ed-surface-soft px-3 py-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs text-ed-muted">{label}</span>
        <span className="text-base font-semibold text-ed-ink">{value ?? "-"}</span>
      </div>
      <p className="mt-1 text-xs text-ed-ink-soft">{description}</p>
    </div>
  );
}
