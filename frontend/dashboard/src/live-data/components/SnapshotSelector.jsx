import { useCallback, useEffect, useMemo, useState } from "react";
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

  const currentSnapshotId = sheet?.currentSnapshotId
    ? Number(sheet.currentSnapshotId)
    : null;
  const selectedSnapshot = useMemo(
    () => snapshots.find((item) => Number(item.id) === currentSnapshotId) || null,
    [snapshots, currentSnapshotId]
  );

  const loadSnapshots = useCallback(async () => {
    if (!sheet?.id) return;
    setLoading(true);
    try {
      const suffix = includeAdjacentDays ? "?includeAdjacentDays=1" : "";
      const result = await api.get(`${apiBase}/${sheet.id}/snapshots${suffix}`);
      setSnapshots(result.data?.snapshots || []);
    } catch (error) {
      onFeedback?.({
        mode: "error",
        message: error.message || "截图列表读取失败",
      });
    } finally {
      setLoading(false);
    }
  }, [apiBase, includeAdjacentDays, onFeedback, sheet?.id]);

  useEffect(() => {
    loadSnapshots();
  }, [loadSnapshots]);

  const handleSelect = async (event) => {
    const snapshotId = Number(event.target.value);
    if (!snapshotId || !sheet?.id || saving) return;
    setSaving(true);
    try {
      await api.patch(`${apiBase}/${sheet.id}/current-snapshot`, {
        snapshotId,
      });
      onFeedback?.({
        mode: "success",
        message: "已切换当前截图，指标已按该截图缓存刷新",
      });
      await onChanged?.();
      await loadSnapshots();
    } catch (error) {
      onFeedback?.({
        mode: "error",
        message: error.message || "切换截图失败",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleOcr = async () => {
    if (!selectedSnapshot || !sheet?.id || ocrRunning) return;
    setOcrRunning(true);
    try {
      await api.post(
        `${apiBase}/${sheet.id}/snapshots/${selectedSnapshot.id}/ocr`,
        {}
      );
      onFeedback?.({
        mode: "success",
        message: "这张截图已完成识别并应用到当前数据单",
      });
      await onChanged?.();
      await loadSnapshots();
    } catch (error) {
      onFeedback?.({
        mode: "error",
        message: error.message || "截图识别失败",
      });
    } finally {
      setOcrRunning(false);
    }
  };

  return (
    <section className="rounded-lg border border-ed-border bg-white p-2">
      <div className="flex flex-col gap-1.5 xl:flex-row xl:items-center xl:justify-between">
        <div className="min-w-0 flex items-center gap-2">
          <h3 className="text-sm font-bold text-ed-ink shrink-0">{title}</h3>
          {selectedSnapshot?.ocrStatus && (
            <span className="rounded bg-gray-100 px-1.5 py-0.5 text-xs text-gray-600">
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
          className="h-8 rounded-md border border-ed-border bg-white px-2.5 text-sm text-ed-ink disabled:bg-gray-50"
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
