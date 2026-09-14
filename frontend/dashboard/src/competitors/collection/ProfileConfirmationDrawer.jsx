import { useEffect, useRef, useState } from "react";
import { Loader2, ExternalLink } from "lucide-react";
import { api } from "@/api";
import { CompetitorTaskDrawer } from "../CompetitorTaskDrawer";
import { PrimaryButton, SecondaryButton } from "./collectionUi";

const newRequestId = () => globalThis.crypto?.randomUUID?.() || `profile-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export function ProfileConfirmationDrawer({ target, onClose, onSaved }) {
  const [lookup, setLookup] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const alive = useRef(true);
  const pending = useRef(false);
  const requestId = useRef(newRequestId());
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const active = ["queued", "claimed"].includes(lookup?.status);
  useEffect(() => {
    if (!active || error) return undefined;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const response = await api.get(`/api/competitors/collection/identity-lookups/${lookup.id}`);
        if (!cancelled) setLookup(response.data);
      } catch (failure) { if (!cancelled) setError(failure.message || "状态读取失败，请重试"); }
    }, 2000);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [lookup, active, error]);

  const begin = async () => {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError("");
    if (["failed", "expired"].includes(lookup?.status)) requestId.current = newRequestId();
    try {
      const response = target.id
        ? await api.post(`/api/competitors/collection/targets/${target.id}/profile-confirmations`, { requestId: requestId.current })
        : await api.post("/api/competitors/collection/profile-confirmations", {
          requestId: requestId.current, accountName: target.name || target.canonicalPlatformUid || target.douyinAccountId,
          canonicalPlatformUid: target.canonicalPlatformUid || target.douyinAccountId,
          collectionSessionId: Number(target.collectionSessionId), targetKind: target.targetKind,
        });
      if (alive.current) setLookup(response.data);
    } catch (failure) { if (alive.current) setError(failure.message || "无法确认主页"); }
    finally { pending.current = false; if (alive.current) setBusy(false); }
  };
  const save = async () => {
    if (pending.current || lookup?.status !== "succeeded" || !lookup.confirmedProfile) return;
    pending.current = true; setBusy(true); setError("");
    try {
      const revision = Number(target.confirmedProfile?.revision ?? 0);
      if (!Number.isSafeInteger(revision) || revision < 0) throw new Error("资料版本无效，请刷新列表后重试");
      const response = target.id
        ? await api.post(`/api/competitors/collection/targets/${target.id}/profile`, {
          lookupId: lookup.id, expectedProfileUid: target.confirmedProfile?.profileUid ?? null, expectedRevision: revision,
        })
        : await api.post("/api/competitors/collection/targets/confirmed", {
          target, confirmation: { lookupId: lookup.id, expectedRevision: revision },
        });
      if (alive.current) onSaved(response.data);
    } catch (failure) { if (alive.current) setError(failure.message || "保存失败，旧资料未变更"); }
    finally { pending.current = false; if (alive.current) setBusy(false); }
  };
  const profile = lookup?.status === "succeeded" ? lookup.confirmedProfile : null;
  return <CompetitorTaskDrawer open onClose={() => { if (!busy) onClose(); }} title={target.id ? "更新资料" : "确认主页并添加"}
    description="在绑定会话中确认主页；确认保存后，后续采集直接访问该主页。" panelId="profile-confirmation-drawer">
    <div className="space-y-5">
      <section className="rounded-lg border border-ed-border bg-ed-surface p-4">
        <h3 className="font-semibold text-ed-ink">{target.name || target.douyinAccountId}</h3>
        <p className="mt-2 break-all text-sm text-ed-muted">{target.targetKind === "enterprise" ? "Author ID" : "抖音号"} · {target.canonicalPlatformUid || target.douyinAccountId}</p>
        <p className="mt-1 text-sm text-ed-muted">会话 · {target.collectionSessionLabel || target.collectionSessionId}</p>
      </section>
      {active ? <p role="status" className="flex items-center gap-2 text-sm text-ed-ink"><Loader2 className="h-4 w-4 animate-spin" />{lookup.status === "queued" ? "等待终端确认，请保持采集终端运行" : "正在确认达人主页"}</p> : null}
      {profile ? <section className="rounded-lg border border-ed-success bg-ed-surface p-4">
        <div className="flex items-center gap-3">{profile.avatar ? <img src={profile.avatar} alt="达人头像" className="h-12 w-12 rounded-full object-cover" referrerPolicy="no-referrer" onError={event => { event.currentTarget.style.display = "none"; }} /> : null}<div><h3 className="font-semibold text-ed-ink">{profile.name}</h3><p className="text-xs text-ed-muted">主页已确认 · 尚未保存</p></div></div>
        <a href={profile.profileUrl} target="_blank" rel="noreferrer" className="mt-3 flex items-center gap-2 break-all text-sm text-ed-primary"><ExternalLink className="h-4 w-4 shrink-0" />查看已确认主页</a>
        {!profile.avatar ? <p className="mt-2 text-xs text-ed-muted">未取得新头像，保存时保留已有头像。</p> : null}
      </section> : null}
      {lookup && !active && !profile ? <p role="alert" className="text-sm text-ed-danger">{lookup.errorMessage || "未获得有效主页，请重新确认。"}</p> : null}
      {error ? <div role="alert" className="rounded-lg bg-ed-danger-soft p-3 text-sm text-ed-danger">{error}{active ? <button className="ml-2 underline" onClick={() => setError("")}>重试读取</button> : null}</div> : null}
      <div className="flex flex-wrap justify-end gap-2 border-t border-ed-border pt-4">
        <SecondaryButton onClick={onClose} disabled={busy}>返回</SecondaryButton>
        {profile ? <PrimaryButton onClick={save} disabled={busy}>{busy ? "保存中…" : target.id ? "确认更新" : "确认添加"}</PrimaryButton>
          : <PrimaryButton onClick={begin} disabled={busy || active}>{busy ? "提交中…" : lookup ? "重新确认" : "确认主页"}</PrimaryButton>}
      </div>
      <p className="text-xs text-ed-muted">关闭不会保存资料。已经发出的终端确认任务可能继续执行。</p>
    </div>
  </CompetitorTaskDrawer>;
}
