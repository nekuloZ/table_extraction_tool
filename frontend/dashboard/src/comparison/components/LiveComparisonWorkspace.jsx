import { useEffect, useMemo, useState } from "react";
import {
  flattenComparisonChains,
  resolveEffectiveChainSelection,
  transitionChainSelection,
} from "../workspaceModel";
import ChainEvidencePanel from "./ChainEvidencePanel";
import ChainMetricMatrix from "./ChainMetricMatrix";
import ChainSelectionPanel from "./ChainSelectionPanel";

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
  const accountId = viewState?.accountId ?? null;
  const chainMetricGroupId = viewState?.chainMetricGroupId || "business";
  const accountMetricGroupId = viewState?.accountMetricGroupId || "business";
  const chainViewMode = viewState?.chainViewMode || "auto";
  const effectiveSelection = useMemo(
    () => resolveEffectiveChainSelection(chains, requestedSelectedIds, requestedFocusChainId),
    [chains, requestedSelectedIds, requestedFocusChainId]
  );
  const selectedIds = effectiveSelection.selectedChainIds;
  const selected = effectiveSelection.selectedChains;
  const focused = effectiveSelection.focusedChain;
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
      accountId,
      accountMetricGroupId,
      chainMetricGroupId,
      selectedChainIds: selectedIds,
      focusChainId: effectiveSelection.focusChainId,
      chainViewMode,
    });
  }, [
    chainViewMode,
    effectiveSelection.focusChainId,
    effectiveSelectionKey,
    accountMetricGroupId,
    accountId,
    chainMetricGroupId,
    onViewStateChange,
    requestedFocusChainId,
    requestedSelectionKey,
    selectedIds,
  ]);

  function updateViewState(patch) {
    onViewStateChange?.({
      accountId,
      accountMetricGroupId,
      chainMetricGroupId,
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
      {selected.length ? (
        <ChainMetricMatrix
          mode={selected.length === 1 ? "single" : "multiple"}
          chain={selected[0]}
          chains={selected}
          source={data.source}
          group={chainMetricGroupId}
          onGroupChange={(nextGroupId) => updateViewState({ chainMetricGroupId: nextGroupId })}
        />
      ) : chains.length ? <p className="comparison-account-empty">选择一条直播链查看单场数据，选择多条进行对比。</p> : null}
      {focused ? <ChainMetricMatrix mode="host-sessions" chain={focused} source={data.source} group={chainMetricGroupId} onGroupChange={(nextGroupId) => updateViewState({ chainMetricGroupId: nextGroupId })} /> : null}
      {focused ? <ChainEvidencePanel key={focused.chainId} chain={focused} source={data.source} /> : null}
    </div>
  );
}
