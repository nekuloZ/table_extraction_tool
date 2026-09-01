import { useState } from "react";
import { api } from "@/api";

function errorMessage(error) {
  return String(error?.message || "配置保存失败，请稍后重试");
}

export function useScheduleConfiguration({ refreshDictionaries }) {
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [sendConfigsOpen, setSendConfigsOpen] = useState(false);
  const [accounts, setAccounts] = useState([]);
  const [sendConfigs, setSendConfigs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const refresh = async () => {
    setLoading(true);
    setError("");
    try {
      const [accountsResponse, configsResponse] = await Promise.all([
        api.get("/api/schedules/accounts"),
        api.get("/api/schedules/send-configs"),
      ]);
      const nextAccounts = Array.isArray(accountsResponse?.data) ? accountsResponse.data : [];
      const nextSendConfigs = Array.isArray(configsResponse?.data) ? configsResponse.data : [];
      setAccounts(nextAccounts);
      setSendConfigs(nextSendConfigs);
      return { accounts: nextAccounts, sendConfigs: nextSendConfigs };
    } catch (err) {
      setError(errorMessage(err));
      return { accounts: [], sendConfigs: [] };
    } finally {
      setLoading(false);
    }
  };

  const openAccounts = async () => {
    setAccountsOpen(true);
    await refresh();
  };

  const openSendConfigs = async () => {
    setSendConfigsOpen(true);
    await refresh();
  };

  const withSaving = async (action) => {
    if (saving) return false;
    setSaving(true);
    setError("");
    try {
      await action();
      await Promise.all([refresh(), refreshDictionaries()]);
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setSaving(false);
    }
  };

  return {
    accountsOpen,
    sendConfigsOpen,
    accounts,
    sendConfigs,
    loading,
    saving,
    error,
    refresh,
    openAccounts,
    openSendConfigs,
    closeAccounts: () => !saving && setAccountsOpen(false),
    closeSendConfigs: () => !saving && setSendConfigsOpen(false),
    dismissError: () => setError(""),
    createAccount: (displayName) =>
      withSaving(() => api.post("/api/schedules/accounts", { displayName })),
    confirmAccount: (accountId) =>
      withSaving(() => api.post(`/api/schedules/accounts/${accountId}/confirm`, {})),
    renameAccount: (accountId, displayName) =>
      withSaving(() =>
        api.patch(`/api/schedules/accounts/${accountId}`, { displayName })
      ),
    mergeAccount: (accountId, targetAccountId) =>
      withSaving(() =>
        api.post(`/api/schedules/accounts/${accountId}/merge`, { targetAccountId })
      ),
    createSendConfig: (payload) =>
      withSaving(() => api.post("/api/schedules/send-configs", payload)),
    updateSendConfig: (configId, payload) =>
      withSaving(() => api.put(`/api/schedules/send-configs/${configId}`, payload)),
  };
}
