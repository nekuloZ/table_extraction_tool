// 采集上传协议：统一处理业务范围、上传元数据和 multipart 截图，网络请求由入口显式注入。
(function initCaptureUploadController(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.CaptureUploadController = api;
})(typeof globalThis === "object" ? globalThis : self, function createCaptureUploadControllerApi() {
  const formalCaptureEndpoints = {
    qianchuan_material: {
      type: "json",
      path: "/api/qianchuan-materials/import",
    },
  };

  function create(dependencies = {}) {
    const {
      Blob: BlobImplementation = globalThis.Blob,
      FormData: FormDataImplementation = globalThis.FormData,
      atob: decodeBase64 = globalThis.atob,
      browserExtensionVersion,
      captureProfile,
      now = () => new Date(),
      recordUploadAttempt = async () => null,
      requestFormData,
      requestJson,
      resolveBrowserSessionWorkstation,
      resolveUploadScope,
    } = dependencies;

    async function uploadAuthorization(input, { diagnostic = false } = {}) {
      const device = await resolveBrowserSessionWorkstation();
      if (!device?.id || !device?.credential) throw new Error("采集电脑尚未授权，请更新并登记插件");
      const deviceOnly = diagnostic || ["compass_live_dashboard", "qianchuan_dashboard"].includes(captureProfileId(input));
      const scope = deviceOnly ? {} : await resolveUploadScope(input);
      if (!deviceOnly && !scope?.accountId && !scope?.connectionId)
        throw new Error("请重新绑定稳定账号后上传");
      return { scope, headers: {
        "x-collector-device-id": device.id, "x-collector-device-credential": device.credential,
      } };
    }

    function withExtensionUploadMetadata(input = {}, defaultStage = "capture_upload") {
      const extensionVersion = browserExtensionVersion();
      const uploadStage = String(input.uploadStage || defaultStage);
      const triggerType = String(input.triggerType || input.rawPayload?.triggerType || "manual");
      return {
        ...input,
        extensionVersion,
        uploadStage,
        triggerType,
        rawPayload: {
          ...(input.rawPayload && typeof input.rawPayload === "object" ? input.rawPayload : {}),
          extensionVersion,
          uploadStage,
          triggerType,
        },
      };
    }

    function errorWithFailureNode(error, failureNode) {
      const next = error instanceof Error ? error : new Error(String(error || "未知错误"));
      if (!next.failureNode) next.failureNode = failureNode;
      return next;
    }

    function dataUrlToBlob(dataUrl) {
      const match = String(dataUrl || "").match(/^data:([^;,]+);base64,(.+)$/);
      if (!match || !BlobImplementation || !decodeBase64) return null;
      const [, mimeType, base64] = match;
      const binary = decodeBase64(base64);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index);
      }
      return new BlobImplementation([bytes], { type: mimeType || "image/png" });
    }

    function firstImageDataUrl(value) {
      if (!value || typeof value !== "object") return "";
      if (
        typeof value.imageDataUrl === "string" &&
        value.imageDataUrl.startsWith("data:image/")
      ) {
        return value.imageDataUrl;
      }
      if (typeof value.dataUrl === "string" && value.dataUrl.startsWith("data:image/")) {
        return value.dataUrl;
      }
      if (Array.isArray(value)) {
        for (const item of value) {
          const found = firstImageDataUrl(item);
          if (found) return found;
        }
        return "";
      }
      for (const item of Object.values(value)) {
        const found = firstImageDataUrl(item);
        if (found) return found;
      }
      return "";
    }

    function stripImageDataUrls(value) {
      if (Array.isArray(value)) return value.map(stripImageDataUrls);
      if (!value || typeof value !== "object") return value;
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          key === "imageDataUrl" || key === "dataUrl"
            ? "[uploaded-with-multipart-image]"
            : stripImageDataUrls(item),
        ])
      );
    }

    function captureProfileId(input = {}) {
      return String(input.rawPayload?.profileId || input.profileId || "").trim();
    }

    function captureUploadedAt(input = {}) {
      return (
        input.uploadedAt ||
        input.capturedAt ||
        input.finishedAt ||
        input.rawPayload?.uploadedAt ||
        input.rawPayload?.capturedAt ||
        input.rawPayload?.finishedAt ||
        now().toISOString()
      );
    }

    function captureScope(input = {}) {
      return {
        roomName: input.roomName || input.rawPayload?.roomName || "",
        accountName: input.accountName || input.rawPayload?.accountName || "",
      };
    }

    function assertCaptureScope(scope = {}, actionName = "采集") {
      const roomName = String(scope.roomName || "").trim();
      const accountName = String(scope.accountName || "").trim();
      if (!roomName) {
        throw new Error(`${actionName}缺少直播间绑定，请在执行器里选择系统直播间后再采集。`);
      }
      if (!accountName) {
        throw new Error(`${actionName}缺少账号绑定，请在执行器里选择账号后再采集。`);
      }
      return { roomName, accountName };
    }

    function sanitizeFilenamePart(value, fallback = "capture") {
      const text = String(value || fallback)
        .replace(/[\\/:*?"<>|]+/g, "-")
        .replace(/\s+/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 80);
      return text || fallback;
    }

    function compactTimestampForFilename(value = now()) {
      const date = value instanceof Date ? value : new Date(value);
      const safeDate = Number.isFinite(date.getTime()) ? date : now();
      const pad = (part) => String(part).padStart(2, "0");
      return `${safeDate.getFullYear()}${pad(safeDate.getMonth() + 1)}${pad(
        safeDate.getDate()
      )}_${pad(safeDate.getHours())}${pad(safeDate.getMinutes())}${pad(
        safeDate.getSeconds()
      )}`;
    }

    function structuredCaptureFilename({
      capturedAt = now(),
      roomName = "",
      accountName = "",
      profileId = "",
      profileLabel = "",
      pageTitle = "",
    } = {}) {
      const profile = captureProfile(profileId);
      const parts = [
        compactTimestampForFilename(capturedAt),
        sanitizeFilenamePart(roomName, "直播间"),
        sanitizeFilenamePart(accountName, "账号"),
        sanitizeFilenamePart(profileLabel || profile.label || pageTitle || profileId, "采集页面"),
      ];
      return `${parts.join("_")}.png`;
    }

    async function uploadLabRun(input = {}) {
      const { scope, headers } = await uploadAuthorization(input, { diagnostic: input.status === "failed" });
      const uploadInput = withExtensionUploadMetadata({ ...input, ...scope }, "capture_log_upload");
      const imageDataUrl = firstImageDataUrl(uploadInput);
      if (imageDataUrl) {
        const blob = dataUrlToBlob(imageDataUrl);
        if (blob) {
          const payload = stripImageDataUrls({
            ...uploadInput,
            uploadedAt: now().toISOString(),
          });
          const formData = new FormDataImplementation();
          formData.append("payload", JSON.stringify(payload));
          formData.append(
            "image",
            blob,
            `${sanitizeFilenamePart(uploadInput.rawPayload?.profileId || "capture")}.png`
          );
          return requestFormData("/api/capture-lab/runs", formData, { headers });
        }
      }
      return requestJson("/api/capture-lab/runs", {
        method: "POST",
        headers,
        body: {
          ...uploadInput,
          uploadedAt: uploadInput.uploadedAt || now().toISOString(),
        },
      });
    }

    async function uploadFormalCapture(input = {}) {
      const profileId = captureProfileId(input);
      const endpoint = formalCaptureEndpoints[profileId];
      if (!endpoint) throw new Error(`未知采集 profile：${profileId || "empty"}`);

      const scope = assertCaptureScope(captureScope(input), "采集上传");
      const scopedInput = withExtensionUploadMetadata(
        {
          ...input,
          ...scope,
          profileId,
          source: "extension",
          uploadedAt: captureUploadedAt(input),
        },
        "business_module_upload"
      );
      const fileName = structuredCaptureFilename({
        capturedAt: scopedInput.uploadedAt,
        roomName: scopedInput.roomName,
        accountName: scopedInput.accountName,
        profileId,
        pageTitle: input.pageTitle || input.rawPayload?.pageTitle || "",
      });
      const payload = stripImageDataUrls({ ...scopedInput, fileName });
      const attempt = {
        executorInstanceId: input.executorInstanceId || input.rawPayload?.executorInstanceId || "",
        profileId,
        roomName: scope.roomName,
        accountName: scope.accountName,
        triggerType: scopedInput.triggerType,
        attemptedAt: scopedInput.uploadedAt,
      };

      try {
        const { scope: authorizedScope, headers } = await uploadAuthorization(input);
        Object.assign(payload, authorizedScope);
        let result;
        if (endpoint.type === "json") {
          result = await requestJson(endpoint.path, { method: "POST", body: payload, headers });
        } else {
          const blob = dataUrlToBlob(firstImageDataUrl(input));
          if (!blob) {
            throw errorWithFailureNode(
              new Error("截图数据为空，无法上传到业务模块"),
              "prepare_upload_payload"
            );
          }
          const formData = new FormDataImplementation();
          formData.append("payload", JSON.stringify(payload));
          formData.append("image", blob, fileName);
          result = await requestFormData(endpoint.path, formData, { headers });
        }

        await recordUploadAttempt({
          ...attempt,
          status: "succeeded",
          failureNode: "",
          details: { endpoint: endpoint.path, fileName },
        });
        return result;
      } catch (error) {
        await recordUploadAttempt({
          ...attempt,
          status: "failed",
          failureNode: error.failureNode || "business_module_upload",
          errorMessage: error.message || "业务模块上传失败",
          details: { endpoint: endpoint.path, fileName },
        });
        throw error;
      }
    }

    return {
      assertCaptureScope,
      errorWithFailureNode,
      sanitizeFilenamePart,
      structuredCaptureFilename,
      uploadFormalCapture,
      uploadLabRun,
    };
  }

  return { create };
});
