import { useEffect, useRef, useState } from "react";
import { employeeAuthEnabled } from "../../auth/employeeFetch.js";
import { createEmployeeSessionController } from "../../auth/employeeSession.js";
import { createStreamerWriter } from "../lib/create-streamer.js";
import { createRequestStore } from "../lib/create-request-storage.js";

// Both module-local writers use the existing employee session controller.
export function useStreamerCreation(api) {
  return useStreamerRequest(api);
}
export function useStreamerRequest(api, { scope = "create", createWriter = createStreamerWriter } = {}) {
  const label = scope === "create" ? "创建" : "生命周期";
  const [state, setState] = useState({ ready: false, ownerKey: "initial", pending: null, error: "" });
  const runtime = useRef(null);
  useEffect(() => {
    const current = { alive: true, writer: null, owner: null, session: null };
    runtime.current = current;
    const publish = patch => { if (current.alive) setState(previous => ({ ...previous, ...patch })); };
    const initialize = owner => {
      if (current.writer && current.owner === owner) { publish({ ready: true, error: "" }); return; }
      current.owner = owner;
      current.writer = null;
      try {
        const requestStore = owner ? createRequestStore(window.sessionStorage, owner, scope) : undefined;
        const writer = createWriter(api, {
          requestStore, expectedEmployeeId: owner || undefined,
          beforeComplete: () => current.verify(writer),
          onPending: pending => { if (current.writer === writer) publish({ pending }); },
        });
        current.writer = writer;
        publish({ ready: true, ownerKey: owner || "preview", pending: writer.pending(), error: "" });
      } catch (error) {
        publish({ ready: false, ownerKey: owner || "preview", pending: null, error: error.message || label + "请求备份无法读取，请重试核对。" });
      }
    };
    const acceptSession = session => {
      if (session.phase === "authenticated" && !session.checking) initialize(session.user.id);
      else publish({ ready: false, error: session.phase === "checking" || session.checking ? "" : "暂时无法核验" + label + "请求所属员工，请重新登录或重试核对；原请求未清除。" });
    };
    let unsubscribe;
    if (employeeAuthEnabled()) {
      current.session = createEmployeeSessionController({ api });
      unsubscribe = current.session.subscribe(acceptSession);
      current.session.refresh();
    } else initialize(null); // Unauthenticated previews never persist personnel requests.
    const refresh = () => current.session?.refresh();
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", onVisible);
    current.refresh = async () => {
      if (current.session) await current.session.refresh();
      else initialize(null);
    };
    current.verify = async writer => {
      await current.refresh();
      const session = current.session?.snapshot();
      if (!current.alive || runtime.current !== current || writer !== current.writer ||
          (session && (session.phase !== "authenticated" || session.checking || session.user.id !== current.owner))) {
        throw new Error("当前员工或页面状态已变化，请核对登录后使用原请求重试；未自动新增请求。");
      }
    };
    return () => {
      current.alive = false;
      unsubscribe?.(); current.session?.dispose();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [api, scope, createWriter]);
  const submit = async values => {
    const current = runtime.current;
    const writer = current?.writer;
    if (!writer) throw new Error(label + "请求尚未核对就绪，请先重试核对。");
    await current.verify(writer);
    // Final identity validation runs before the writer clears its recovery record.
    return writer.submit(values);
  };
  return { ...state, submit, refresh: () => runtime.current?.refresh() };
}
