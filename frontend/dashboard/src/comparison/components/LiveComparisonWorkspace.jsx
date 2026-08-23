import { useEffect, useMemo, useState } from "react";
import { formatMetric } from "../comparisonMetricSchema";
import {
  flattenComparisonChains,
  resolveEffectiveChainSelection,
  transitionChainSelection,
} from "../workspaceModel";
import AccountComparisonTable from "./AccountComparisonTable";
import AccountSummary from "./AccountSummary";
import ChainEvidencePanel from "./ChainEvidencePanel";
import ChainMetricMatrix from "./ChainMetricMatrix";
import ChainSelectionPanel from "./ChainSelectionPanel";

function comparisonCaption(accountId, comparison) {
  const account = (comparison?.accountTotals || []).find((item) => item.accountId === accountId);
  if (!account || account.availability !== "available") return "基准期不可用";
  const primary = Object.values(account.metrics || {}).find((metric) => Number.isFinite(metric.delta));
  if (!primary) return "基准期无可比指标";
  const direction = primary.delta >= 0 ? "↑" : "↓";
  return `${direction} 较前一等长周期`;
}

function AccountPerformanceSummary({ account, source, comparison }) {
  if (!account) return null;
  const isQianchuan = source === "qianchuan";
  const primaryKey = isQianchuan ? "qianchuanSpend" : "liveRevenue";
  const secondaryKey = isQianchuan ? "qianchuanPaymentRoi" : "netRevenue";
  const metrics = isQianchuan
    ? [
      { label: "千次曝光成本", value: formatMetric(account.metrics?.qianchuanCostPerThousandExposure, "qianchuanCostPerThousandExposure") },
      { label: "净 ROI", value: formatMetric(account.metrics?.qianchuanNetRevenueRoi, "qianchuanNetRevenueRoi") },
      { label: "整体订单成本", value: formatMetric(account.metrics?.qianchuanTotalOrderCost, "qianchuanTotalOrderCost") },
      { label: "直播退款率", value: formatMetric(account.metrics?.qianchuanLiveRefundRate, "qianchuanLiveRefundRate") },
    ]
    : [
      { label: "成交人数 / 件数", value: `${formatMetric(account.metrics?.dealPeople, "dealPeople")} / ${formatMetric(account.metrics?.dealItems, "dealItems")}` },
      { label: "曝光进入 / 观看成交", value: `${formatMetric(account.metrics?.exposureEntryRate, "exposureEntryRate")} / ${formatMetric(account.metrics?.viewConversionRate, "viewConversionRate")}` },
      { label: "退款金额 / 退款率", value: `${formatMetric(account.metrics?.refundAmount, "refundAmount")} / ${formatMetric(account.metrics?.returnRate, "returnRate")}` },
      { label: "每小时成交", value: formatMetric(account.metrics?.hourlyGmv, "hourlyGmv") },
    ];
  return (
    <AccountSummary
      account={`${account.accountName || "账号未确认"} · 完整指标`}
      caption={comparisonCaption(account.accountId, comparison)}
      primaryLabel={isQianchuan ? "投放消耗" : "直播间成交金额"}
      primaryValue={(
        <>
          {formatMetric(account.metrics?.[primaryKey], primaryKey)}
          <span className="text-sm text-ed-muted">{isQianchuan ? `整体 ROI ${formatMetric(account.metrics?.[secondaryKey], secondaryKey)}` : `净成交 ${formatMetric(account.metrics?.[secondaryKey], secondaryKey)}`}</span>
        </>
      )}
      metrics={metrics}
    />
  );
}

function selectedIdsKey(ids) {
  return (ids || []).join("\u0000");
}

/**
 * 对比页以范围与账号汇总为主，场次链只承担细粒度比较和审计证据。
 * 组件不在浏览器中合并链、重算指标或解释异常。
 */
export function LiveComparisonWorkspace({ data, viewState, onViewStateChange }) {
  const chains = useMemo(() => flattenComparisonChains(data), [data]);
  const accounts = data?.accounts || [];
  const [notice, setNotice] = useState("");
  const requestedSelectedIds = viewState?.selectedChainIds || [];
  const requestedFocusChainId = viewState?.focusChainId || "";
  const groupId = viewState?.groupId || "business";
  const selectedAccountId = viewState?.accountId ?? null;
  const chainViewMode = viewState?.chainViewMode || "auto";
  const effectiveSelection = useMemo(
    () => resolveEffectiveChainSelection(chains, requestedSelectedIds, requestedFocusChainId),
    [chains, requestedSelectedIds, requestedFocusChainId]
  );
  const selectedIds = effectiveSelection.selectedChainIds;
  const selected = effectiveSelection.selectedChains;
  const focused = effectiveSelection.focusedChain;
  const selectedAccount = (data?.summary?.accountTotals || []).find((account) => account.accountId === selectedAccountId) || null;
  const requestedSelectionKey = selectedIdsKey(requestedSelectedIds);
  const effectiveSelectionKey = selectedIdsKey(selectedIds);

  useEffect(() => {
    if (
      requestedSelectionKey === effectiveSelectionKey
      && requestedFocusChainId === effectiveSelection.focusChainId
    ) {
      return;
    }
    onViewStateChange?.({
      accountId: selectedAccountId,
      groupId,
      selectedChainIds: selectedIds,
      focusChainId: effectiveSelection.focusChainId,
      chainViewMode,
    });
  }, [
    chainViewMode,
    effectiveSelection.focusChainId,
    effectiveSelectionKey,
    groupId,
    onViewStateChange,
    requestedFocusChainId,
    requestedSelectionKey,
    selectedAccountId,
    selectedIds,
  ]);

  function updateViewState(patch) {
    onViewStateChange?.({
      accountId: selectedAccountId,
      groupId,
      selectedChainIds: selectedIds,
      focusChainId: effectiveSelection.focusChainId,
      chainViewMode,
      ...patch,
    });
  }

  function handleSelect(chainId) {
    const next = transitionChainSelection(effectiveSelection, chainId);
    setNotice(next.notice);
    if (next.notice) return;
    updateViewState({
      selectedChainIds: next.selectedChainIds,
      focusChainId: next.focusChainId,
    });
  }

  return (
    <div className="comparison-workspace">
      <AccountComparisonTable
        summary={data.summary}
        source={data.source}
        comparison={data.comparison}
        selectedAccountId={selectedAccountId}
        onSelectAccount={(accountId) => updateViewState({ accountId })}
      />
      <AccountPerformanceSummary account={selectedAccount} source={data.source} comparison={data.comparison} />
      <ChainSelectionPanel
        accounts={accounts}
        chains={chains}
        selectedIds={selectedIds}
        onSelect={handleSelect}
        onClear={() => {
          setNotice("");
          updateViewState({ selectedChainIds: [], focusChainId: "" });
        }}
        notice={notice}
        viewMode={chainViewMode}
        onViewModeChange={(nextChainViewMode) => updateViewState({ chainViewMode: nextChainViewMode })}
      />
      {selected.length >= 2 ? <ChainMetricMatrix mode="multiple" chains={selected} source={data.source} group={groupId} onGroupChange={(nextGroupId) => updateViewState({ groupId: nextGroupId })} /> : null}
      {focused ? <ChainMetricMatrix mode="single" chain={focused} source={data.source} group={groupId} onGroupChange={(nextGroupId) => updateViewState({ groupId: nextGroupId })} /> : null}
      {focused ? <ChainMetricMatrix mode="host-sessions" chain={focused} source={data.source} group={groupId} onGroupChange={(nextGroupId) => updateViewState({ groupId: nextGroupId })} /> : null}
      {focused ? <ChainEvidencePanel key={focused.chainId} chain={focused} source={data.source} /> : null}
    </div>
  );
}
