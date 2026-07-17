import { useCallback, useEffect, useRef, useState } from "react";
import { FolderOpen, ImagePlus } from "lucide-react";
import {
  localScreenshotKey,
  localScreenshotLabel,
  matchLocalScreenshots,
} from "@/live-data/lib/localScreenshots";

const isDemo = import.meta.env.VITE_DEMO_MODE;

function buildDemoLocalFiles(sheet, keywords = []) {
  const date = sheet?.businessDate?.replace(/-/g, "") || "20260716";
  const room = sheet?.roomName || "护肤直播间";
  const account = sheet?.accountName || "大号";
  const hour = Math.floor((sheet?.startMinute || 480) / 60);
  const minute = (sheet?.startMinute || 480) % 60;
  const time = `${String(hour).padStart(2, "0")}${String(minute).padStart(2, "0")}`;
  const isQianchuan = keywords.some((k) => k.toLowerCase().includes("qianchuan"));
  const baseNames = isQianchuan
    ? [`${date}_${time}_千川大屏_${room}_${account}.png`]
    : [
        `${date}_${time}_直播大屏_${room}_${account}.png`,
        `${date}_${time}_中控_${room}_${account}.png`,
      ];
  return baseNames.map((name, idx) => ({
    name,
    webkitRelativePath: `demo-screenshots/${room}/${name}`,
    type: "image/png",
    size: 102400 + idx * 1024,
    lastModified: Date.now() - idx * 60000,
  }));
}


export function LocalScreenshotLibrary({
  sheet,
  uploading,
  onUpload,
  localPoolKeywords = [],
}) {
  const folderRef = useRef(null);
  const localFilesRef = useRef([]);
  const [localCandidates, setLocalCandidates] = useState([]);
  const [selectedLocalKey, setSelectedLocalKey] = useState("");
  const [localTotal, setLocalTotal] = useState(0);
  const [hasReadFolder, setHasReadFolder] = useState(false);

  const bindFolderInput = useCallback((node) => {
    folderRef.current = node;
    if (!node) return;

    // React 对非标准布尔属性的序列化不稳定，直接写 DOM 保证打开文件夹选择器。
    node.setAttribute("webkitdirectory", "");
    node.setAttribute("directory", "");
    node.setAttribute("mozdirectory", "");
    node.webkitdirectory = true;
  }, []);

  useEffect(() => {
    if (isDemo && sheet) {
      const files = buildDemoLocalFiles(sheet, localPoolKeywords);
      localFilesRef.current = files;
      const candidates = matchLocalScreenshots(files, sheet, localPoolKeywords);
      setHasReadFolder(true);
      setLocalTotal(files.length);
      setLocalCandidates(candidates);
      setSelectedLocalKey(candidates[0] ? localScreenshotKey(candidates[0]) : "");
      return;
    }

    if (!hasReadFolder) {
      setLocalCandidates([]);
      setSelectedLocalKey("");
      return;
    }

    const candidates = matchLocalScreenshots(
      localFilesRef.current,
      sheet,
      localPoolKeywords
    );
    setLocalCandidates(candidates);
    setSelectedLocalKey((currentKey) => {
      const currentStillMatches = candidates.some(
        (file) => localScreenshotKey(file) === currentKey
      );
      return currentStillMatches ? currentKey : candidates[0] ? localScreenshotKey(candidates[0]) : "";
    });
  }, [hasReadFolder, localPoolKeywords, sheet]);

  const handleFolder = useCallback(
    (files) => {
      const list = [...(files || [])];
      localFilesRef.current = list;
      const candidates = matchLocalScreenshots(list, sheet, localPoolKeywords);
      setHasReadFolder(true);
      setLocalTotal(list.length);
      setLocalCandidates(candidates);
      setSelectedLocalKey(candidates[0] ? localScreenshotKey(candidates[0]) : "");
      if (!candidates.length) {
        onUpload(
          null,
          "本地截图库没有匹配当前日期、直播间、账号和页面类型的 PNG/JPEG 截图"
        );
      }
    },
    [localPoolKeywords, onUpload, sheet]
  );

  const selectedLocalFile = localCandidates.find(
    (file) => localScreenshotKey(file) === selectedLocalKey
  );

  return (
    <section className="rounded-lg border border-ed-border bg-ed-surface p-3">
      <input
        ref={bindFolderInput}
        type="file"
        hidden
        multiple
        webkitdirectory=""
        directory=""
        mozdirectory=""
        onChange={(e) => {
          handleFolder(e.target.files);
          e.target.value = "";
        }}
      />

      <div className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h4 className="text-sm font-bold text-ed-ink">本地截图库</h4>
            <p className="mt-0.5 text-xs text-ed-muted">
              选择截图根目录，只筛选当前场次附近的截图。
            </p>
          </div>
          <button
            type="button"
            onClick={() => folderRef.current?.click()}
            disabled={uploading}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-ed-border bg-ed-surface px-2.5 text-sm text-ed-ink hover:bg-ed-surface-soft disabled:opacity-50"
          >
            <FolderOpen className="w-4 h-4" />
            选择根目录
          </button>
        </div>

        <div className="rounded-md bg-ed-surface-soft px-2.5 py-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium text-ed-ink">
              {hasReadFolder
                ? `已读取 ${localTotal} 个文件`
                : "尚未选择本地截图根目录"}
            </span>
            {hasReadFolder && (
              <span className="rounded bg-ed-surface px-1.5 py-0.5 text-ed-muted">
                匹配当前场次 {localCandidates.length} 张
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-ed-muted">
            匹配会忽略根目录名称，避免根目录里的直播间或账号字样误伤筛选。
          </p>
        </div>

        {localCandidates.length > 0 ? (
          <div className="grid grid-cols-1 gap-2 lg:grid-cols-[minmax(0,1fr)_auto]">
            <select
              className="h-8 min-w-0 rounded-md border border-ed-border bg-ed-surface px-2 text-xs text-ed-ink"
              value={selectedLocalKey}
              onChange={(event) => setSelectedLocalKey(event.target.value)}
              aria-label="选择本地截图"
            >
              {localCandidates.map((file) => (
                <option key={localScreenshotKey(file)} value={localScreenshotKey(file)}>
                  {localScreenshotLabel(file)}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!selectedLocalFile || uploading}
              onClick={() => onUpload(selectedLocalFile)}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-ed-primary px-3 text-xs font-medium text-ed-primary hover:bg-ed-primary/5 disabled:opacity-50"
            >
              <ImagePlus className="w-4 h-4" />
              设为当前并识别
            </button>
          </div>
        ) : (
          <div className="flex min-h-[2rem] items-center rounded-md border border-dashed border-ed-border px-3 text-xs text-ed-muted">
            {hasReadFolder
              ? "没有匹配当前场次的截图，请确认截图文件名或子目录包含日期、直播间、账号和页面类型。"
              : "读取后会在这里列出候选截图。"}
          </div>
        )}
      </div>
    </section>
  );
}

