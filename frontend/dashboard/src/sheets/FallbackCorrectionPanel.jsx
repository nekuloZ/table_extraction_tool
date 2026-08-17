import { useEffect, useState } from "react";
import { Calculator, ImagePlus, X } from "lucide-react";
import { OcrSupplementFlow } from "@/sheets/OcrSupplementFlow";
import { ManualCalculationFlow } from "@/sheets/ManualCalculationFlow";

export function FallbackCorrectionPanel({
  sheetId,
  disabled = false,
  fields = [],
  onPrepareOcr,
  onSubmitOcr,
  onSubmitManual,
}) {
  const [mode, setMode] = useState("");

  useEffect(() => {
    setMode("");
  }, [sheetId]);

  return (
    <section className="rounded-lg border border-ed-border bg-ed-surface p-3 md:p-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-sm font-bold text-ed-ink">补录与校正</h3>
          <p className="mt-1 text-xs text-ed-muted">
            插件自动上传仍是正常路径。以下操作只创建候选，核对并采用后才会影响当前数据。
          </p>
        </div>
        {mode ? (
          <button
            type="button"
            onClick={() => setMode("")}
            className="inline-flex h-8 w-fit items-center gap-1 rounded-md border border-ed-border bg-ed-surface px-2.5 text-xs font-semibold text-ed-ink"
          >
            <X className="h-3.5 w-3.5" />返回选择
          </button>
        ) : null}
      </div>

      {!mode ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={() => setMode("ocr")}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink hover:bg-ed-surface-soft disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ImagePlus className="h-4 w-4" />有截图，OCR 补录
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setMode("manual")}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-ed-warning/35 bg-ed-warning-soft px-3 text-sm font-semibold text-ed-warning hover:bg-ed-warning-soft/70 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Calculator className="h-4 w-4" />无截图，人工核算
          </button>
        </div>
      ) : null}

      {mode === "ocr" ? (
        <div className="mt-3">
          <OcrSupplementFlow
            disabled={disabled}
            fields={fields.filter((field) => field.acceptsInput)}
            onPrepare={onPrepareOcr}
            onSubmit={onSubmitOcr}
          />
        </div>
      ) : null}
      {mode === "manual" ? (
        <div className="mt-3">
          <ManualCalculationFlow
            disabled={disabled}
            fields={fields}
            onSubmit={onSubmitManual}
            initiallyOpen
          />
        </div>
      ) : null}
    </section>
  );
}
