import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/api";
import { Button } from "@tremor/react";
import { Eye, RefreshCw } from "lucide-react";

const OCR_LABELS = {
  recognized: "已OCR",
  empty: "空结果",
  failed: "识别失败",
  pending: "未OCR",
};

const PROFILE_LABELS = {
  compass_live_dashboard: "直播大屏",
  qianchuan_dashboard: "千川大屏",
  qianchuan_material: "素材页",
};

function formatCaptureTime(snapshot) {
  const value = snapshot?.capturedAt || snapshot?.uploadedAt;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "--:--";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function snapshotLabel(snapshot) {
  const status = OCR_LABELS[snapshot.ocrStatus] || snapshot.status || "未知";
  return [
    formatCaptureTime(snapshot),
    snapshot.roomName,
    snapshot.accountName,
    PROFILE_LABELS[snapshot.profileType] || snapshot.profileType,
    status,
  ]
    .filter(Boolean)
    .join("｜");
}

function canRunOcr(snapshot) {
  return Boolean(snapshot) && snapshot.ocrStatus !== "recognized";
}

export function SnapshotSelector({
  sheet,
  apiBase,
  title = "当前截图",
  description = "可从同直播间、同账号的历史截图中手动切换。",
  onChanged,
  onImageOpen,
  onFeedback,
}) {
  const [snapshots, setSnapshots] = useState([]);
  const [includeAdjacentDays, setIncludeAdjacentDays] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [ocrRunning, setOcrRunning] = useState(false);
  const requestSequenceRef = useRef(0);
  const mutationSequenceRef = useRef(0);
  const activeContextRef = useRef({ apiBase, sheetId: sheet?.id });
  activeContextRef.current = { apiBase, sheetId: sheet?.id };

  const isActiveContext = useCallback((requestedApiBase, requestedSheetId) => {
    const active = activeContextRef.current;
    return (
      active.apiBase === requestedApiBase &&
      Number(active.sheetId) === Number(requestedSheetId)
    );
  }, []);


  const currentSnapshotId = sheet?.currentSnapshotId
    ? Number(sheet.currentSnapshotId)
    : null;
  const selectedSnapshot = useMemo(
    () => snapshots.find((item) => Number(item.id) === currentSnapshotId) || null,
    [snapshots, currentSnapshotId]
  );

  const loadSnapshots = useCallback(async () => {
    const requestedSheetId = sheet?.id;
    const requestedApiBase = apiBase;
    if (!requestedSheetId || !isActiveContext(requestedApiBase, requestedSheetId)) {
      return;
    }
    const requestSequence = ++requestSequenceRef.current;
    setLoading(true);
    try {
      const suffix = includeAdjacentDays ? "?includeAdjacentDays=1" : "";
      const result = await api.get(
        `${requestedApiBase}/${requestedSheetId}/snapshots${suffix}`
      );
      if (
        requestSequence !== requestSequenceRef.current ||
        !isActiveContext(requestedApiBase, requestedSheetId)
      ) return;
      setSnapshots(result.data?.snapshots || []);
    } catch (error) {
      if (
        requestSequence !== requestSequenceRef.current ||
        !isActiveContext(requestedApiBase, requestedSheetId)
      ) return;
      onFeedback?.({
        mode: "error",
        message: error.message || "截图列表读取失败",
      });
    } finally {
      if (
        requestSequence === requestSequenceRef.current &&
        isActiveContext(requestedApiBase, requestedSheetId)
      ) {
        setLoading(false);
      }
    }
  }, [apiBase, includeAdjacentDays, isActiveContext, onFeedback, sheet?.id]);

  useEffect(() => {
    setSnapshots([]);
    setSaving(false);
    setOcrRunning(false);
    loadSnapshots();
    return () => {
      requestSequenceRef.current += 1;
      mutationSequenceRef.current += 1;
    };
  }, [loadSnapshots]);

  const handleSelect = async (event) => {
    const snapshotId = Number(event.target.value);
    const requestedSheetId = sheet?.id;
    const requestedApiBase = apiBase;
    if (!snapshotId || !requestedSheetId || saving) return;
    const mutationSequence = ++mutationSequenceRef.current;
    const isCurrentOperation = () =>
      mutationSequence === mutationSequenceRef.current &&
      isActiveContext(requestedApiBase, requestedSheetId);
    setSaving(true);
    try {
      await api.patch(`${requestedApiBase}/${requestedSheetId}/current-snapshot`, {
        snapshotId,
      });
      if (!isCurrentOperation()) return;
      onFeedback?.({
        mode: "success",
        message: "已切换当前截图，指标已按该截图缓存刷新",
      });
      await onChanged?.();
      if (!isCurrentOperation()) return;
      await loadSnapshots();
    } catch (error) {
      if (!isCurrentOperation()) return;
      onFeedback?.({
        mode: "error",
        message: error.message || "切换截图失败",
      });
    } finally {
      if (isCurrentOperation()) setSaving(false);
    }
  };

  const handleOcr = async () => {
    const requestedSheetId = sheet?.id;
    const requestedApiBase = apiBase;
    const requestedSnapshotId = selectedSnapshot?.id;
    if (!requestedSnapshotId || !requestedSheetId || ocrRunning) return;
    const mutationSequence = ++mutationSequenceRef.current;
    const isCurrentOperation = () =>
      mutationSequence === mutationSequenceRef.current &&
      isActiveContext(requestedApiBase, requestedSheetId);
    setOcrRunning(true);
    try {
      await api.post(
        `${requestedApiBase}/${requestedSheetId}/snapshots/${requestedSnapshotId}/ocr`,
        {}
      );
      if (!isCurrentOperation()) return;
      onFeedback?.({
        mode: "success",
        message: "这张截图已完成识别并应用到当前数据单",
      });
      await onChanged?.();
      if (!isCurrentOperation()) return;
      await loadSnapshots();
    } catch (error) {
      if (!isCurrentOperation()) return;
      onFeedback?.({
        mode: "error",
        message: error.message || "截图识别失败",
      });
    } finally {
      if (isCurrentOperation()) setOcrRunning(false);
    }
  };

  return (
    <section className="rounded-lg border border-ed-border bg-ed-surface p-2">
      <div className="flex flex-col gap-1.5 xl:flex-row xl:items-center xl:justify-between">
        <div className="min-w-0 flex items-center gap-2">
          <h3 className="text-sm font-bold text-ed-ink shrink-0">{title}</h3>
          {selectedSnapshot?.ocrStatus && (
            <span className="rounded bg-ed-surface-soft px-1.5 py-0.5 text-xs text-ed-muted">
              {OCR_LABELS[selectedSnapshot.ocrStatus] ||
                selectedSnapshot.ocrStatus}
            </span>
          )}
          <span className="hidden md:inline truncate text-xs text-ed-muted">
            {description}
          </span>
        </div>
        <label className="flex items-center gap-2 text-xs text-ed-muted shrink-0">
          <input
            type="checkbox"
            checked={includeAdjacentDays}
            onChange={(event) => setIncludeAdjacentDays(event.target.checked)}
          />
          前后一天
        </label>
      </div>

      <div className="mt-1.5 grid grid-cols-1 gap-2 lg:grid-cols-[minmax(0,1fr)_auto_auto]">
        <select
          className="h-8 rounded-md border border-ed-border bg-ed-surface px-2.5 text-sm text-ed-ink disabled:bg-ed-surface-soft"
          value={currentSnapshotId || ""}
          onChange={handleSelect}
          disabled={loading || saving || !snapshots.length}
          aria-label="选择当前截图"
        >
          <option value="">
            {loading
              ? "正在读取截图..."
              : snapshots.length
                ? "请选择截图"
                : "暂无同直播间截图"}
          </option>
          {snapshots.map((snapshot) => (
            <option key={snapshot.id} value={snapshot.id}>
              {snapshotLabel(snapshot)}
            </option>
          ))}
        </select>

        <Button
          type="button"
          variant="secondary"
          icon={Eye}
          onClick={onImageOpen}
          disabled={!currentSnapshotId}
          className="h-8"
        >
          查看当前图
        </Button>
        <Button
          type="button"
          variant="secondary"
          icon={RefreshCw}
          loading={ocrRunning}
          disabled={!canRunOcr(selectedSnapshot) || saving}
          onClick={handleOcr}
          className="h-8"
        >
          识别这张截图
        </Button>
      </div>
    </section>
  );
}
