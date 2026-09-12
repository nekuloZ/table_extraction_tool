import { useEffect, useRef, useState } from "react";
import { ExternalLink, LoaderCircle } from "lucide-react";
import { fetchComparisonSheetReview } from "../sheetReviewApi";
import { formatMetric } from "../comparisonMetricSchema";
import {
  coverageLabel,
  createAuditContext,
  resolveAuditResult,
  selectionLabel,
  timeRange,
} from "../workspaceModel";

function ReviewAuditTrail({ review }) {
  const fields = new Map((review?.metricRegistry?.fields || []).map((field) => [field.key, field]));
  const continuation = Object.entries(review?.continuationAudits || {}).map(([key, audit]) => ({ key, audit, type: "continuation" }));
  const corrections = Object.entries(review?.legacyCorrectionAudits || {}).map(([key, audit]) => ({ key, audit, type: "correction" }));
  const entries = [...corrections, ...continuation];

  if (!entries.length) {
    return <p className="comparison-audit-empty">本数据单没有修正或接播扣减审计项。</p>;
  }

  const readable = (value, kind) => {
    const candidate = value && typeof value === "object" ? value.value : value;
    return Number.isFinite(Number(candidate))
      ? formatMetric({ value: Number(candidate), kind }, "")
      : "-";
  };

  return (
    <div className="comparison-audit-grid">
      {entries.map(({ key, audit, type }) => {
        const field = fields.get(key);
        const values = type === "correction"
          ? [["OCR 原值", audit.originalValue], ["修正值", audit.correctedValue], ["前序值", audit.predecessorValue], ["系统计算值", audit.calculatedValue]]
          : [["本场累计值", audit.sourceValue], ["前序值", audit.predecessorValue], ["系统计算值", audit.calculatedValue]];
        return (
          <article key={`${type}:${key}`} className={`comparison-audit-card ${type === "correction" ? "is-correction" : ""}`}>
            <strong>{field?.label || key}</strong>
            <span>{type === "correction" ? "已修正" : "接播扣减"}</span>
            <p>{values.map(([label, value]) => `${label} ${readable(value, field?.kind)}`).join(" → ")}</p>
          </article>
        );
      })}
    </div>
  );
}

export default function ChainEvidencePanel({ chain, source, initialSourceSheetId }) {
  const sheets = (chain.segments || []).filter((sheet) => Number.isInteger(sheet.sourceSheetId));
  const firstSheetId = sheets.find(sheet=>sheet.sourceSheetId===initialSourceSheetId)?.sourceSheetId || sheets[0]?.sourceSheetId || null;
  const [selectedSheetId, setSelectedSheetId] = useState(firstSheetId);
  const [audit, setAudit] = useState({ status: "idle", review: null, error: "" });
  const activeAuditContextRef = useRef(null);
  const requestIdRef = useRef(0);
  const selectedSheet = sheets.find((sheet) => sheet.sourceSheetId === selectedSheetId) || sheets[0] || null;
  const selectedSourceSheetId = selectedSheet?.sourceSheetId || null;

  useEffect(() => {
    setSelectedSheetId(firstSheetId);
  }, [chain.chainId, firstSheetId, source]);

  useEffect(() => {
    activeAuditContextRef.current = null;
    setAudit({ status: "idle", review: null, error: "" });
    return () => {
      activeAuditContextRef.current = null;
    };
  }, [chain.chainId, selectedSourceSheetId, source]);

  async function loadAudit() {
    if (!selectedSheet || audit.status === "loading") return;
    const context = createAuditContext({
      source,
      chainId: chain.chainId,
      sourceSheetId: selectedSheet.sourceSheetId,
      requestId: ++requestIdRef.current,
    });
    activeAuditContextRef.current = context;
    setAudit({ status: "loading", review: null, error: "" });
    try {
      const response = await fetchComparisonSheetReview(source, selectedSheet.sourceSheetId);
      const nextAudit = resolveAuditResult(activeAuditContextRef.current, context, {
        status: "ready",
        review: response?.data || response,
        error: "",
      });
      if (nextAudit) setAudit(nextAudit);
    } catch (error) {
      const nextAudit = resolveAuditResult(activeAuditContextRef.current, context, {
        status: "error",
        review: null,
        error: error?.message || "审计读取失败",
      });
      if (nextAudit) setAudit(nextAudit);
    }
  }

  function selectSheet(sourceSheetId) {
    activeAuditContextRef.current = null;
    setSelectedSheetId(sourceSheetId);
    setAudit({ status: "idle", review: null, error: "" });
  }

  return (
    <section className="comparison-evidence" aria-label="来源数据单与审计证据">
      <div className="comparison-evidence-mark">链</div>
      <div className="comparison-evidence-copy">
        <strong>{selectionLabel(chain)}</strong>
        <span>{chain.topologyStatus === "confirmed" ? `实际续播 ${chain.segments?.length || 0} 段；${coverageLabel(chain.coverage) || "暂无已确认来源值"}` : "续播关系待确认；保留单场证据，不按时间自动合并。"}</span>
      </div>
      <button type="button" className="comparison-button" onClick={loadAudit} disabled={!selectedSheet || audit.status === "loading"}>
        {audit.status === "loading" ? <LoaderCircle size={15} className="animate-spin" /> : <ExternalLink size={15} />}
        查看审计与数据单
      </button>
      {sheets.length > 1 ? (
        <div className="comparison-evidence-sheets">
          {sheets.map((sheet) => (
            <button
              key={sheet.sourceSheetId}
              type="button"
              className={sheet.sourceSheetId === selectedSourceSheetId ? "is-selected" : ""}
              onClick={() => selectSheet(sheet.sourceSheetId)}
            >
              数据单 #{sheet.sourceSheetId} · {timeRange(sheet.startMinute, sheet.endMinute)}{sheet.inScope === false ? " · 前序证据（不计入本组）" : ""}
            </button>
          ))}
        </div>
      ) : null}
      {audit.status === "error" ? <p role="alert" className="comparison-audit-error">审计链未能读取：{audit.error}</p> : null}
      {audit.status === "ready" ? <ReviewAuditTrail review={audit.review} /> : null}
    </section>
  );
}
