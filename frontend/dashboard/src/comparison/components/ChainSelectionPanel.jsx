import { useMemo } from "react";
import { buildTimelinePlacement, CHAIN_MAP_AXIS } from "../timelinePlacement";
import {
  displayDateWithWeekday,
  hostSequence,
  minuteLabel,
  resolveChainViewMode,
  selectedChainsById,
  selectionLabel,
  timeRange,
} from "../workspaceModel";

const CHAIN_MAP_START_MINUTE = CHAIN_MAP_AXIS.startMinute;
const CHAIN_MAP_END_MINUTE = CHAIN_MAP_AXIS.endMinute;
const CHAIN_MAP_TICKS = [6, 9, 12, 15, 18, 21, 24, 26].map((hour) => hour * 60);

function axisPosition(minute) {
  return ((Number(minute) - CHAIN_MAP_START_MINUTE) / (CHAIN_MAP_END_MINUTE - CHAIN_MAP_START_MINUTE)) * 100;
}

function timelineHostSessions(chain) {
  const sessions = (chain.hostSessions || []).filter((session) => (
    Number.isFinite(session.startMinute) && Number.isFinite(session.endMinute)
  ));
  if (sessions.length) return sessions;
  return [{
    hostSessionId: `${chain.chainId}:fallback`,
    hostName: hostSequence(chain),
    startMinute: chain.startMinute,
    endMinute: chain.endMinute,
  }];
}

function InlineChainMap({ chains, selectedIds, onSelect }) {
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const rows = useMemo(() => {
    const orderedChains = [...chains].sort((left, right) => (
      String(left.businessDate).localeCompare(String(right.businessDate))
      || String(left.accountId ?? "").localeCompare(String(right.accountId ?? ""))
      || String(left.accountName).localeCompare(String(right.accountName))
      || Number(left.startMinute) - Number(right.startMinute)
    ));
    return [...orderedChains.reduce((groups, chain) => {
      const accountKey = chain.accountId ?? `unresolved:${chain.accountName}`;
      const key = `${chain.businessDate}\u0000${accountKey}`;
      const row = groups.get(key) || {
        key,
        businessDate: chain.businessDate,
        accountId: chain.accountId ?? null,
        accountName: chain.accountName,
        chains: [],
      };
      row.chains.push(chain);
      groups.set(key, row);
      return groups;
    }, new Map()).values()];
  }, [chains]);

  return (
    <div className="comparison-chain-map" role="listbox" aria-label="当前范围的连续直播链" aria-multiselectable="true">
      <div className="comparison-chain-map-axis" aria-hidden="true">
        <span>账号 / 日期</span>
        <div>
          {CHAIN_MAP_TICKS.map((tick) => (
            <span key={tick} style={{ left: `${axisPosition(tick)}%` }}>{tick === 26 * 60 ? "次日 02:00" : minuteLabel(tick)}</span>
          ))}
        </div>
      </div>
      {rows.map((row) => (
        <div className="comparison-chain-map-row" key={row.key}>
          <div className="comparison-chain-map-row-label">
            <strong>{displayDateWithWeekday(row.businessDate)}</strong>
            <span>{row.accountName || "账号未确认"}</span>
          </div>
          <div className="comparison-chain-map-track">
            {CHAIN_MAP_TICKS.map((tick) => <i key={tick} style={{ left: `${axisPosition(tick)}%` }} />)}
            {row.chains.map((chain) => {
              const isSelected = selectedSet.has(chain.chainId);
              const sessions = timelineHostSessions(chain);
              const showHostSegments = isSelected && sessions.length > 1;
              const placement = buildTimelinePlacement(chain);
              if (placement.kind !== "proportional") {
                return (
                  <button
                    key={chain.chainId}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`m-1 flex min-h-8 w-[calc(100%-0.5rem)] items-center rounded border border-dashed border-ed-border bg-ed-surface-soft px-2 text-left text-xs text-ed-muted ${isSelected ? "border-ed-success text-ed-ink" : ""}`}
                    title={`${selectionLabel(chain)} · ${placement.label}`}
                    onClick={() => onSelect(chain.chainId)}
                  >
                    {chain.accountName} · {placement.label}
                  </button>
                );
              }
              return (
                <button
                  key={chain.chainId}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  title={`${selectionLabel(chain)} · ${hostSequence(chain)}`}
                  className={`comparison-chain-map-block ${isSelected ? "is-selected" : ""} ${chain.topologyStatus === "confirmed" ? "is-confirmed" : "is-unconfirmed"}`}
                  style={{ left: `${placement.left}%`, width: `${placement.width}%` }}
                  onClick={() => onSelect(chain.chainId)}
                >
                  {showHostSegments ? sessions.map((session, index) => {
                    const duration = Number(chain.endMinute) - Number(chain.startMinute);
                    const left = ((Number(session.startMinute) - Number(chain.startMinute)) / duration) * 100;
                    const width = ((Number(session.endMinute) - Number(session.startMinute)) / duration) * 100;
                    if (!Number.isFinite(left) || !Number.isFinite(width) || left < 0 || width <= 0 || left + width > 100) {
                      return null;
                    }
                    return <span key={session.hostSessionId || `${chain.chainId}:${index}`} className="comparison-chain-map-host" style={{ left: `${left}%`, width: `${width}%` }}>{session.hostName || "主播未确认"}</span>;
                  }) : <span>{hostSequence(chain)} · {timeRange(chain.startMinute, chain.endMinute)}</span>}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <footer><span className="is-selected">■ 已选择</span><span>□ 独立开播 / 关系待确认</span><span>点击场次加入或移出对比</span></footer>
    </div>
  );
}

function ChainDateMatrix({ accounts, chains, selectedIds, onSelect }) {
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const { dates, chainsByAccountDate } = useMemo(() => {
    const dates = [...new Set(chains.map((chain) => chain.businessDate).filter(Boolean))].sort();
    const chainsByAccountDate = chains.reduce((result, chain) => {
      const accountKey = chain.accountId ?? `unresolved:${chain.accountName}`;
      const key = `${accountKey}\u0000${chain.businessDate}`;
      result.set(key, [...(result.get(key) || []), chain]);
      return result;
    }, new Map());
    return { dates, chainsByAccountDate };
  }, [chains]);

  return (
    <div className="overflow-x-auto" tabIndex="0" aria-label="按日期和账号排列的连续直播链矩阵">
      <div className="grid min-w-[760px] gap-px border border-ed-border bg-ed-border" style={{ gridTemplateColumns: `minmax(150px, 1.1fr) repeat(${dates.length}, minmax(112px, 1fr))` }}>
        <div className="bg-ed-surface-soft px-3 py-2 text-xs font-semibold text-ed-muted">账号 / 日期</div>
        {dates.map((date) => <div key={date} className="bg-ed-surface-soft px-2 py-2 text-xs font-semibold text-ed-muted">{displayDateWithWeekday(date)}</div>)}
        {accounts.map((account) => {
          const accountKey = account.accountId ?? `unresolved:${account.accountName}`;
          return [
            <div key={`${accountKey}:label`} className="bg-ed-surface px-3 py-2 text-sm font-semibold text-ed-ink">{account.accountName || "账号未确认"}</div>,
            ...dates.map((date) => {
              const dateChains = chainsByAccountDate.get(`${accountKey}\u0000${date}`) || [];
              return (
                <div key={`${accountKey}:${date}`} className="flex min-h-12 flex-col gap-1 bg-ed-surface p-1.5">
                  {dateChains.map((chain) => {
                    const selected = selectedSet.has(chain.chainId);
                    return (
                      <button
                        key={chain.chainId}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => onSelect(chain.chainId)}
                        className={`rounded border px-1.5 py-1 text-left text-[11px] leading-tight ${selected ? "border-ed-ink bg-ed-surface-soft text-ed-ink" : "border-ed-border text-ed-muted hover:border-ed-ink"}`}
                      >
                        <strong className="block font-medium">{timeRange(chain.startMinute, chain.endMinute)}</strong>
                        <span>{chain.timeEvidenceStatus === "verified" ? hostSequence(chain) : "实际时段待核验"}</span>
                      </button>
                    );
                  })}
                </div>
              );
            }),
          ];
        })}
      </div>
    </div>
  );
}

export default function ChainSelectionPanel({
  accounts,
  chains,
  selectedIds,
  onSelect,
  onClear,
  notice,
  viewMode,
  onViewModeChange,
}) {
  const selected = useMemo(() => selectedChainsById(chains, selectedIds), [chains, selectedIds]);
  const dateCount = useMemo(() => new Set(chains.map((chain) => chain.businessDate).filter(Boolean)).size, [chains]);
  const resolvedView = resolveChainViewMode(viewMode, dateCount);

  return (
    <section className="comparison-panel comparison-account-details" aria-labelledby="comparison-account-details-title">
      <header className="comparison-panel-head">
        <div>
          <h2 id="comparison-account-details-title">连续直播链</h2>
          <p>{resolvedView === "timeline" ? "范围不超过 3 天时优先按真实时段展示；时段未核验时只显示文字状态。" : "按日期和账号对比连续直播链；点击任一链查看完整单场与链内主播时段。"}</p>
        </div>
        <div className="comparison-picker-actions">
          <span className="comparison-counter">{selected.length} / 4 场次对比</span>
          {selected.length ? <button type="button" className="comparison-button" onClick={onClear}>清空场次</button> : null}
        </div>
      </header>
      <nav className="comparison-field-tabs" aria-label="连续直播链展示方式">
        {[["auto", `自动 · ${dateCount <= 3 ? "时间轴" : "矩阵"}`], ["timeline", "时间轴"], ["matrix", "矩阵"]].map(([id, label]) => (
          <button key={id} type="button" className={viewMode === id ? "is-active" : ""} onClick={() => onViewModeChange(id)}>{label}</button>
        ))}
      </nav>
      {!chains.length ? <p className="comparison-account-empty">当前范围没有可选择的连续直播链。</p> : (
        resolvedView === "timeline"
          ? <InlineChainMap chains={chains} selectedIds={selectedIds} onSelect={onSelect} />
          : <ChainDateMatrix accounts={accounts} chains={chains} selectedIds={selectedIds} onSelect={onSelect} />
      )}
      {notice ? <p className="comparison-picker-notice" role="status">{notice}</p> : null}
    </section>
  );
}
