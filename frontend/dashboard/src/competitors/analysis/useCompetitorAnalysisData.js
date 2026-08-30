import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/api";

export const COMPETITOR_ANALYSIS_VIEW_STATES = Object.freeze([
  "loading",
  "initial_error",
  "empty",
  "partial",
  "success",
  "stale",
]);

export const COMPETITOR_CLASSIFICATION_STATES = Object.freeze([
  "loading",
  "fresh",
  "initial_unavailable",
  "stale",
]);

const EMPTY_ANALYSIS_DATA = Object.freeze({
  profiles: [],
  sessions: [],
  collectionTargets: [],
});

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function errorText(result, fallback) {
  const message = result?.reason?.message;
  return String(message || fallback).trim();
}

export function useCompetitorAnalysisData() {
  const [data, setData] = useState(EMPTY_ANALYSIS_DATA);
  const [viewState, setViewState] = useState("loading");
  const [classificationState, setClassificationState] = useState("loading");
  const [message, setMessage] = useState("");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastSuccessfulAt, setLastSuccessfulAt] = useState(null);
  const dataRef = useRef(EMPTY_ANALYSIS_DATA);
  const classificationTargetsRef = useRef([]);
  const hasSuccessfulDataRef = useRef(false);
  const hasSuccessfulClassificationRef = useRef(false);
  const requestIdRef = useRef(0);

  const refresh = useCallback(async () => {
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    const hasPreviousData = hasSuccessfulDataRef.current;

    if (hasPreviousData) {
      setIsRefreshing(true);
    } else {
      setViewState("loading");
    }
    setMessage("");

    const [profilesResult, sessionsResult, targetsResult] = await Promise.allSettled([
      api.get("/api/competitors/profiles"),
      api.get("/api/competitors/sessions"),
      api.get("/api/competitors/collection/targets"),
    ]);

    if (requestId !== requestIdRef.current) return;

    const primaryFailure = [profilesResult, sessionsResult].find(
      (result) => result.status === "rejected"
    );
    if (primaryFailure) {
      setMessage(errorText(primaryFailure, "读取同行分析失败"));
      setViewState(hasPreviousData ? "stale" : "initial_error");
      setIsRefreshing(false);
      return;
    }

    const hasClassificationSnapshot = hasSuccessfulClassificationRef.current;
    const targetsAvailable = targetsResult.status === "fulfilled";
    const collectionTargets = targetsAvailable
      ? asArray(targetsResult.value?.data)
      : classificationTargetsRef.current;
    const nextClassificationState = targetsAvailable
      ? "fresh"
      : hasClassificationSnapshot
        ? "stale"
        : "initial_unavailable";

    if (targetsAvailable) {
      classificationTargetsRef.current = collectionTargets;
      hasSuccessfulClassificationRef.current = true;
    }

    const nextData = {
      profiles: asArray(profilesResult.value?.data),
      sessions: asArray(sessionsResult.value?.data),
      collectionTargets,
    };
    dataRef.current = nextData;
    hasSuccessfulDataRef.current = true;
    setData(nextData);
    setClassificationState(nextClassificationState);
    setLastSuccessfulAt(new Date().toISOString());
    setIsRefreshing(false);

    if (!targetsAvailable) {
      setMessage(
        hasClassificationSnapshot
          ? "同行证据已更新，分类正在显示最近一次成功读取的结果。"
          : "同行证据已更新，但分类暂不可读；实际品类筛选已暂停。"
      );
      setViewState("partial");
      return;
    }

    setViewState(
      nextData.profiles.length || nextData.sessions.length ? "success" : "empty"
    );
  }, []);

  const saveProfileNote = useCallback(async (uid, note) => {
    const profileUid = String(uid || "").trim();
    if (!profileUid) throw new Error("达人 uid 缺失");
    const response = await api.patch(
      `/api/competitors/profiles/${encodeURIComponent(profileUid)}/note`,
      { note }
    );
    const savedProfile = response?.data;
    if (!savedProfile?.uid) throw new Error("保存备注后未返回达人档案");

    // 忽略一个更早发出的读取结果，避免它把刚保存的备注覆盖为旧值。
    requestIdRef.current += 1;
    const nextData = {
      ...dataRef.current,
      profiles: dataRef.current.profiles.map((profile) =>
        profile.uid === savedProfile.uid ? { ...profile, ...savedProfile } : profile
      ),
    };
    dataRef.current = nextData;
    setData(nextData);
    setIsRefreshing(false);
    return savedProfile;
  }, []);

  useEffect(() => {
    refresh();
    return () => {
      requestIdRef.current += 1;
    };
  }, [refresh]);

  return {
    ...data,
    viewState,
    classificationState,
    canFilterClassification: classificationState === "fresh" || classificationState === "stale",
    message,
    isRefreshing,
    lastSuccessfulAt,
    refresh,
    saveProfileNote,
  };
}