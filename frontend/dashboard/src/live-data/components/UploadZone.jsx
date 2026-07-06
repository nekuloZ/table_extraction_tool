import { useCallback, useEffect, useRef, useState } from "react";
import { Upload, ClipboardPaste, FolderOpen } from "lucide-react";

function screenshotTimeLabel(file) {
  const path = file.webkitRelativePath || file.name || "";
  const match = path.match(/(\d{4})(\d{2})(\d{2})[_-](\d{2})(\d{2})/);
  if (match) return `${match[2]}/${match[3]} ${match[4]}:${match[5]}`;

  const date = new Date(file.lastModified || Date.now());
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

function localScreenshotKey(file) {
  return `${file.webkitRelativePath || file.name}-${file.lastModified}-${file.size}`;
}

function localScreenshotLabel(file) {
  const name = file.webkitRelativePath || file.name;
  return `${screenshotTimeLabel(file)}｜${name.split(/[\\/]/).pop()}`;
}

function isImageFile(file) {
  return (
    ["image/png", "image/jpeg"].includes(file.type) ||
    /\.(png|jpe?g)$/i.test(file.name || "")
  );
}

function scopedLocalScreenshots(files, sheet, keywords = []) {
  const images = [...(files || [])].filter(isImageFile);
  const room = String(sheet?.roomName || "").trim();
  const account = String(sheet?.accountName || "").trim();
  const scoped = images.filter((file) => {
    const text = String(file.webkitRelativePath || file.name || "");
    return (!room || text.includes(room)) && (!account || text.includes(account));
  });
  const typed = keywords.length
    ? scoped.filter((file) => {
        const text = String(file.webkitRelativePath || file.name || "");
        return keywords.some((keyword) => text.includes(keyword));
      })
    : scoped;

  return (typed.length ? typed : scoped)
    .sort(
      (a, b) =>
        (b.lastModified || 0) - (a.lastModified || 0) ||
        String(b.name).localeCompare(String(a.name))
    )
    .slice(0, 200);
}

export function UploadZone({
  sheet,
  uploading,
  onUpload,
  localPoolKeywords = [],
}) {
  const dropRef = useRef(null);
  const fileRef = useRef(null);
  const folderRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const [localCandidates, setLocalCandidates] = useState([]);
  const [selectedLocalKey, setSelectedLocalKey] = useState("");
  const hasSnapshot = Boolean(sheet?.currentSnapshotId);

  const bindFolderInput = useCallback((node) => {
    folderRef.current = node;
    if (!node) return;

    // React 对非标准布尔属性的序列化不稳定，直接写 DOM 保证打开文件夹选择器。
    node.setAttribute("webkitdirectory", "");
    node.setAttribute("directory", "");
    node.setAttribute("mozdirectory", "");
    node.webkitdirectory = true;
  }, []);

  const handleFile = useCallback(
    (file) => {
      if (!file) return;
      if (!isImageFile(file)) {
        onUpload(null, "文件格式不支持，请选择 PNG 或 JPEG");
        return;
      }
      onUpload(file);
    },
    [onUpload]
  );

  const handlePaste = useCallback(async () => {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imageType = item.types.find((type) => type.startsWith("image/"));
        if (!imageType) continue;
        const blob = await item.getType(imageType);
        handleFile(new File([blob], "clipboard.png", { type: imageType }));
        return;
      }
      onUpload(null, "剪贴板中没有图片");
    } catch (err) {
      onUpload(null, `无法直接读取剪贴板：${err.message}`);
    }
  }, [handleFile, onUpload]);

  const handleFolder = useCallback(
    (files) => {
      const candidates = scopedLocalScreenshots(files, sheet, localPoolKeywords);
      setLocalCandidates(candidates);
      setSelectedLocalKey(candidates[0] ? localScreenshotKey(candidates[0]) : "");
      if (!candidates.length) {
        onUpload(
          null,
          "本地截图夹里没有匹配当前直播间和账号的 PNG/JPEG 截图"
        );
      }
    },
    [localPoolKeywords, onUpload, sheet]
  );

  useEffect(() => {
    const onDocumentPaste = (event) => {
      const file = [...(event.clipboardData?.files || [])].find((item) =>
        item.type.startsWith("image/")
      );
      if (file) {
        event.preventDefault();
        handleFile(file);
      }
    };
    document.addEventListener("paste", onDocumentPaste);
    return () => document.removeEventListener("paste", onDocumentPaste);
  }, [handleFile]);

  const selectedLocalFile = localCandidates.find(
    (file) => localScreenshotKey(file) === selectedLocalKey
  );

  const status = (() => {
    if (sheet?.status === "failed") {
      return { mode: "error", text: "上次识别失败", detail: "请重新上传清晰原图" };
    }
    if (sheet?.status === "processing" || uploading) {
      return {
        mode: "busy",
        text: uploading ? "正在上传并识别" : "正在识别",
        detail: "通常需要几秒钟",
      };
    }
    if (hasSnapshot) return { mode: "success", text: "已有关联截图", detail: "可在截图池切换" };
    return { mode: "", text: "等待上传", detail: "" };
  })();

  return (
    <div className="rounded-lg border border-ed-border bg-white p-2">
      <div
        ref={dropRef}
        role="button"
        tabIndex={0}
        onClick={() => fileRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            fileRef.current?.click();
          }
        }}
        onDragEnter={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleFile(e.dataTransfer.files[0]);
        }}
        className={`flex flex-col lg:flex-row lg:items-center justify-between gap-2 rounded-md border border-dashed px-2.5 py-2 transition-colors cursor-pointer ${
          isDragging
            ? "border-ed-primary bg-ed-primary/5"
            : "border-ed-border bg-ed-surface-soft"
        }`}
      >
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg"
          hidden
          onChange={(e) => {
            handleFile(e.target.files[0]);
            e.target.value = "";
          }}
        />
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
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-ed-border bg-white text-ed-primary">
            <Upload className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <strong className="block truncate text-sm text-ed-ink">
              {hasSnapshot ? "新增截图并设为当前" : "上传这场截图"}
            </strong>
            <span className="block truncate text-xs text-ed-muted">
              {hasSnapshot
                ? "旧截图、OCR 和修正会保留"
                : "支持 PNG、JPEG，最低 600 × 400"}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handlePaste();
            }}
            disabled={uploading}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-ed-border bg-white px-2.5 text-sm text-ed-ink hover:bg-ed-surface-soft disabled:opacity-50"
          >
            <ClipboardPaste className="w-4 h-4" />
            粘贴截图 <kbd className="hidden sm:inline text-xs">Ctrl+V</kbd>
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              folderRef.current?.click();
            }}
            disabled={uploading}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-ed-border bg-white px-2.5 text-sm text-ed-ink hover:bg-ed-surface-soft disabled:opacity-50"
          >
            <FolderOpen className="w-4 h-4" />
            选择截图文件夹
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              fileRef.current?.click();
            }}
            disabled={uploading}
            className="inline-flex h-8 items-center rounded-md bg-ed-primary px-3 text-sm font-medium text-white hover:bg-ed-primary/90 disabled:opacity-50"
          >
            选择文件
          </button>
        </div>
      </div>

      {localCandidates.length > 0 && (
        <div className="mt-1.5 flex flex-col gap-2 rounded-md bg-ed-surface-soft px-2.5 py-2 sm:flex-row sm:items-center">
          <span className="text-xs font-medium text-ed-ink">
            本地截图夹 · {localCandidates.length} 张匹配
          </span>
          <select
            className="min-w-0 flex-1 rounded-md border border-ed-border bg-white px-2 py-1.5 text-xs text-ed-ink"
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
            onClick={() => handleFile(selectedLocalFile)}
            className="inline-flex items-center justify-center px-3 py-1.5 rounded-md border border-ed-primary text-ed-primary text-xs font-medium hover:bg-ed-primary/5 disabled:opacity-50"
          >
            上传选中
          </button>
        </div>
      )}

      <div className="mt-1.5 flex items-center gap-2 text-xs">
        <span
          className={`w-2 h-2 rounded-full ${
            status.mode === "error"
              ? "bg-red-500"
              : status.mode === "busy"
                ? "bg-blue-500 animate-pulse"
                : status.mode === "success"
                  ? "bg-green-500"
                  : "bg-gray-300"
          }`}
        />
        <span className="font-medium text-ed-ink">{status.text}</span>
        {status.detail && <span className="text-ed-muted">{status.detail}</span>}
      </div>
    </div>
  );
}
