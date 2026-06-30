import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/api";
import { Layout } from "@/components/Layout";
import { useQianchuanSheets } from "@/qianchuan-data/hooks/useSheets";
import { SheetList } from "@/qianchuan-data/components/SheetList";
import { SheetDetail } from "@/qianchuan-data/components/SheetDetail";
import { ContextDialog } from "@/qianchuan-data/components/ContextDialog";
import { shanghaiDate } from "@/lib/date";
import { Button } from "@tremor/react";
import {
  ChevronLeft,
  ChevronRight,
  Calendar,
  RotateCw,
  ExternalLink,
  Link2,
} from "lucide-react";

export function QianchuanDataView() {
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [hostFilter, setHostFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [contextOpen, setContextOpen] = useState(false);
  const [materialTasks, setMaterialTasks] = useState([]);
  const [linkDrafts, setLinkDrafts] = useState({});
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkSavingKey, setLinkSavingKey] = useState("");
  const [linkError, setLinkError] = useState("");
  const [linkNotice, setLinkNotice] = useState("");

  const {
    day,
    loading,
    error,
    rooms,
    streamers,
    selectedRoom,
    setSelectedRoom,
    selectedId,
    setSelectedId,
    selectedSheet,
    uploading,
    refresh,
    uploadFile,
    confirmSheet,
    updateContext,
  } = useQianchuanSheets(selectedDate);

  const linkRows = useMemo(
    () => buildLinkRows(materialTasks, selectedRoom),
    [materialTasks, selectedRoom]
  );

  const loadMaterialTasks = useCallback(async () => {
    setLinkLoading(true);
    setLinkError("");
    try {
      const result = await api.get(
        `/api/qianchuan-materials/tasks?date=${encodeURIComponent(selectedDate)}`
      );
      const tasks = result.data?.tasks || [];
      setMaterialTasks(tasks);
      setLinkDrafts((previous) => {
        const next = { ...previous };
        for (const row of buildLinkRows(tasks)) {
          if (next[row.key] === undefined) {
            next[row.key] = row.qianchuanUrl || "";
          }
        }
        return next;
      });
    } catch (err) {
      setMaterialTasks([]);
      setLinkError(err.message || "加载千川账号链接配置失败");
    } finally {
      setLinkLoading(false);
    }
  }, [selectedDate]);

  useEffect(() => {
    loadMaterialTasks();
  }, [loadMaterialTasks]);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("date") === selectedDate) return;
    url.searchParams.set("date", selectedDate);
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, [selectedDate]);

  const saveMaterialLink = useCallback(
    async (row) => {
      const qianchuanUrl = String(linkDrafts[row.key] || "").trim();
      setLinkSavingKey(row.key);
      setLinkError("");
      setLinkNotice("");
      try {
        await api.put("/api/qianchuan-materials/links", {
          roomName: row.roomName,
          accountName: row.accountName,
          qianchuanUrl,
        });
        setLinkNotice(
          `${row.roomName} · ${row.accountName} 的千川推广页链接已保存。`
        );
        await loadMaterialTasks();
      } catch (err) {
        setLinkError(err.message || "保存千川账号链接失败");
      } finally {
        setLinkSavingKey("");
      }
    },
    [linkDrafts, loadMaterialTasks]
  );

  const refreshAll = useCallback(async () => {
    await Promise.all([refresh(), loadMaterialTasks()]);
  }, [refresh, loadMaterialTasks]);

  return (
    <Layout>
      <div className="h-[calc(100vh-7rem)] md:h-[calc(100vh-3.5rem)] flex flex-col">
        <header className="mb-3 md:mb-4 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3 md:gap-4">
          <div>
            <p className="text-xs font-semibold tracking-wide text-ed-muted uppercase">
              运营模块 · 每日千川数据单
            </p>
            <h1 className="text-xl md:text-2xl font-bold text-ed-ink mt-1">
              千川数据
            </h1>
            <p className="text-sm text-ed-ink-soft mt-1">
              {day.sheets.length > 0
                ? `${day.sheets.length} 场排班 · ${
                    day.sheets.filter((sheet) => sheet.status === "completed")
                      .length
                  } 场已处理`
                : "按排班顺序补齐每一场千川后台数据。"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 rounded-md border border-ed-border bg-ed-surface">
              <button
                type="button"
                onClick={() => setSelectedDate((d) => addDays(d, -1))}
                className="p-2 rounded hover:bg-ed-surface-soft text-ed-ink-soft"
                aria-label="前一天"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-2 px-2">
                <Calendar className="w-4 h-4 text-ed-muted" />
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="bg-transparent text-sm text-ed-ink outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => setSelectedDate((d) => addDays(d, 1))}
                className="p-2 rounded hover:bg-ed-surface-soft text-ed-ink-soft"
                aria-label="后一天"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <Button
              variant="secondary"
              onClick={() => setSelectedDate(shanghaiDate())}
            >
              今天
            </Button>
            <Button
              variant="secondary"
              icon={RotateCw}
              onClick={refreshAll}
              loading={loading || linkLoading}
            >
              刷新
            </Button>
          </div>
        </header>

        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* Room tabs */}
        <div className="mb-2 flex flex-wrap items-center gap-2">
          {day.sheets.length > 0 &&
            [...new Set(day.sheets.map((s) => s.roomName).filter(Boolean))].map(
              (room) => (
                <button
                  key={room}
                  type="button"
                  onClick={() => {
                    setSelectedRoom(room);
                    setHostFilter("");
                  }}
                  className={`flex items-center gap-2 px-3 md:px-4 py-1.5 md:py-2 rounded-md text-sm font-medium border transition-colors ${
                    selectedRoom === room
                      ? "bg-ed-primary text-white border-ed-primary"
                      : "bg-ed-surface border-ed-border text-ed-ink-soft hover:text-ed-ink"
                  }`}
                >
                  <span>{room}</span>
                  <span
                    className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-xs ${
                      selectedRoom === room
                        ? "bg-white/20 text-white"
                        : "bg-ed-border text-ed-muted"
                    }`}
                  >
                    {day.sheets.filter((s) => s.roomName === room).length}
                  </span>
                </button>
              )
            )}
        </div>

        <QianchuanLinkConfig
          rows={linkRows}
          drafts={linkDrafts}
          onDraftChange={(key, value) =>
            setLinkDrafts((previous) => ({ ...previous, [key]: value }))
          }
          onSave={saveMaterialLink}
          savingKey={linkSavingKey}
          loading={linkLoading}
          error={linkError}
          notice={linkNotice}
          selectedRoom={selectedRoom}
        />

        <div className="flex-1 min-h-0 flex flex-col lg:flex-row border border-ed-border rounded-xl overflow-hidden bg-ed-surface">
          <SheetList
            sheets={day.sheets}
            issues={day.issues}
            selectedRoom={selectedRoom}
            setSelectedRoom={setSelectedRoom}
            selectedId={selectedId}
            setSelectedId={setSelectedId}
            hostFilter={hostFilter}
            setHostFilter={setHostFilter}
            statusFilter={statusFilter}
            setStatusFilter={setStatusFilter}
            loading={loading}
          />
          <SheetDetail
            sheet={selectedSheet}
            uploading={uploading}
            onUpload={uploadFile}
            onConfirm={confirmSheet}
            onContextOpen={() => setContextOpen(true)}
          />
        </div>
      </div>

      <ContextDialog
        isOpen={contextOpen}
        onClose={() => setContextOpen(false)}
        sheet={selectedSheet}
        rooms={rooms}
        streamers={streamers}
        onSave={updateContext}
      />
    </Layout>
  );
}

function initialDate() {
  const value = new URLSearchParams(window.location.search).get("date");
  return /^\d{4}-\d{2}-\d{2}$/.test(value || "") ? value : shanghaiDate();
}

function addDays(value, days) {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function linkKey(roomName, accountName) {
  return `${roomName || "未命名直播间"}::${accountName || "未填写账号"}`;
}

function buildLinkRows(tasks, selectedRoom = "") {
  const rows = new Map();
  for (const task of tasks || []) {
    const roomName = task.roomName || "未命名直播间";
    const accountName = task.accountName || "未填写账号";
    if (selectedRoom && roomName !== selectedRoom) continue;
    const key = linkKey(roomName, accountName);
    if (!rows.has(key)) {
      rows.set(key, {
        key,
        roomName,
        accountName,
        qianchuanUrl: task.qianchuanUrl || "",
        sheetCount: 0,
        missingCount: 0,
      });
    }
    const row = rows.get(key);
    row.sheetCount += 1;
    if (!task.qianchuanUrl) row.missingCount += 1;
    if (task.qianchuanUrl) row.qianchuanUrl = task.qianchuanUrl;
  }
  return Array.from(rows.values()).sort((left, right) =>
    `${left.roomName}${left.accountName}`.localeCompare(
      `${right.roomName}${right.accountName}`,
      "zh-Hans-CN"
    )
  );
}

function QianchuanLinkConfig({
  rows,
  drafts,
  onDraftChange,
  onSave,
  savingKey,
  loading,
  error,
  notice,
  selectedRoom,
}) {
  const missingCount = rows.filter((row) => !row.qianchuanUrl).length;
  const configuredCount = rows.length - missingCount;

  return (
    <section className="mb-3 rounded-xl border border-ed-border bg-ed-surface px-3 py-2.5">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-start gap-2">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-ed-primary/10 text-ed-primary">
            <Link2 className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-ed-ink">
                千川账号链接配置
              </h2>
              <span className="rounded-full bg-ed-surface-soft px-2 py-0.5 text-xs text-ed-muted">
                {rows.length
                  ? `${configuredCount}/${rows.length} 已配置`
                  : loading
                    ? "加载中"
                    : "暂无账号"}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-ed-ink-soft">
              按「直播间 + 账号」保存千川推广详情页 URL；素材插件只会打开这里配置的指定 adId。
            </p>
          </div>
        </div>
        <p className="shrink-0 text-xs text-ed-muted">
          当前范围：{selectedRoom || "全部直播间"}
        </p>
      </div>

      {error && (
        <div className="mt-2 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="mt-2 rounded-lg border border-emerald-100 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
          {notice}
        </div>
      )}

      <div className="mt-2 space-y-2">
        {rows.length === 0 && (
          <div className="rounded-lg border border-dashed border-ed-border bg-ed-surface-soft px-3 py-3 text-sm text-ed-muted">
            {loading
              ? "正在加载账号配置…"
              : "当前日期还没有可配置的千川数据单。"}
          </div>
        )}
        {rows.map((row) => {
          const draft = drafts[row.key] ?? row.qianchuanUrl ?? "";
          const isSaving = savingKey === row.key;
          const changed = draft.trim() !== (row.qianchuanUrl || "").trim();
          return (
            <div
              key={row.key}
              className="grid grid-cols-1 gap-2 rounded-lg border border-ed-border bg-white px-3 py-2 lg:grid-cols-[13rem_1fr_auto]"
            >
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-ed-ink">
                  {row.roomName}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-ed-muted">
                  <span>{row.accountName}</span>
                  <span>·</span>
                  <span>{row.sheetCount} 场</span>
                  {!row.qianchuanUrl && (
                    <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-700">
                      缺链接
                    </span>
                  )}
                </div>
              </div>
              <input
                value={draft}
                onChange={(event) => onDraftChange(row.key, event.target.value)}
                placeholder="https://qianchuan.jinritemai.com/uni-prom/detail?...&adId=..."
                className="min-w-0 rounded-lg border border-ed-border bg-ed-surface-soft px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:bg-white"
              />
              <div className="flex items-center gap-2">
                {row.qianchuanUrl && (
                  <a
                    href={row.qianchuanUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-ed-border px-3 text-sm text-ed-ink-soft hover:text-ed-primary"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    打开
                  </a>
                )}
                <button
                  type="button"
                  disabled={!draft.trim() || isSaving || (!changed && row.qianchuanUrl)}
                  onClick={() => onSave(row)}
                  className="h-9 rounded-lg bg-ed-primary px-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-ed-muted"
                >
                  {isSaving ? "保存中…" : "保存"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
