import { useEffect, useRef, useState } from "react";
import { api } from "@/api";
import { apiErrorCode, scheduleRecovery } from "@/lib/api-recovery";
import { accountProductApi } from "@/schedule/accountProductApi";
import { createLatestRequestGuard } from "@/schedule/lib/requestSequence";
import { roomSettingsDraft, roomProductOptions, roomSettingsPayload } from "@/schedule/lib/roomSettings";

export function useScheduleRoomSettings({
  activeRoomRecord,
  refreshDictionaries,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [roomNameDraft, setRoomNameDraft] = useState("");
  const [productIdDraft, setProductIdDraft] = useState("");
  const [products, setProducts] = useState([]);
  const [productsLoading, setProductsLoading] = useState(false);
  const [productsError, setProductsError] = useState("");
  const baseline = useRef(null);
  const mutation = useRef(false);
  const productRequests = useRef(createLatestRequestGuard());
  const [accountIdsDraft, setAccountIdsDraft] = useState([]);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState(null);

  useEffect(() => () => productRequests.current.invalidate(), []);

  const reloadProducts = async () => {
    const request = productRequests.current.begin();
    setProductsLoading(true);
    setProductsError("");
    try {
      const next = roomProductOptions(await accountProductApi.products());
      if (productRequests.current.isCurrent(request)) setProducts(next);
    } catch (err) {
      if (productRequests.current.isCurrent(request)) {
        setProductsError(err.message || "品字典读取失败，请重试。");
      }
    } finally {
      if (productRequests.current.isCurrent(request)) setProductsLoading(false);
    }
  };

  const open = () => {
    if (mutation.current) return;
    try {
      const draft = roomSettingsDraft(activeRoomRecord);
      baseline.current = draft;
      setRoomNameDraft(draft.name);
      setProductIdDraft(draft.productId);
      setAccountIdsDraft(draft.accountIds);
    } catch (err) {
      setFeedback({mode: "warning", message: err.message});
      return;
    }
    setProducts([]);
    setError("");
    setFeedback(null);
    setIsOpen(true);
    void reloadProducts();
  };

  const close = () => {
    if (!mutation.current) {
      productRequests.current.invalidate();
      setIsOpen(false);
    }
  };

  const toggleAccount = (accountId) => {
    const normalizedId = Number(accountId);
    setAccountIdsDraft((current) =>
      current.includes(normalizedId)
        ? current.filter((id) => id !== normalizedId)
        : [...current, normalizedId]
    );
  };

  const save = async (event) => {
    event.preventDefault();
    if (!baseline.current || mutation.current || productsLoading || productsError) return;
    let payload;
    try {
      payload = roomSettingsPayload({baseline: baseline.current, name: roomNameDraft,
        productId: productIdDraft, accountIds: accountIdsDraft, products});
    } catch (err) {
      setError(err.message);
      return;
    }
    // Pin identity AND revision to the opened form, not the current room tab.
    const roomId = baseline.current.roomId;
    mutation.current = true;
    setSaving(true);
    setError("");
    try {
      await api.put(`/api/schedules/rooms/${roomId}`, payload);
      let refreshed = false;
      try { refreshed = (await refreshDictionaries())?.ok === true; } catch { /* write already committed */ }
      setIsOpen(false);
      setFeedback({
        mode: refreshed ? "success" : "warning",
        message: refreshed ? `${payload.name} 的直播间设置已保存。`
          : "设置已保存，但页面刷新失败。请刷新页面核对，无需重复提交。",
      });
    } catch (err) {
      setError(apiErrorCode(err) === "REVISION_CONFLICT"
        ? "直播间设置已被更新，当前输入已保留。请先记录修改，关闭后刷新页面并重新核对，不能直接覆盖。"
        : apiErrorCode(err) === "SCHEDULE_PRODUCT_CONFLICT"
          ? "改品会使未来排班不再符合资格。当前输入已保留，请先核对相关主播的品或处理未来排班。"
          : scheduleRecovery(err).message);
    } finally {
      mutation.current = false;
      setSaving(false);
    }
  };

  return {
    isOpen,
    saving,
    roomNameDraft,
    setRoomNameDraft,
    productIdDraft,
    setProductIdDraft,
    products,
    productsLoading,
    productsError,
    reloadProducts,
    accountIdsDraft,
    error,
    feedback,
    open,
    close,
    toggleAccount,
    save,
    dismissFeedback: () => setFeedback(null),
  };
}
