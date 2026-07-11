(function pairBrowserSessionContainerFromLocalPage() {
  if (location.hostname !== "127.0.0.1" || location.pathname !== "/pair") return;

  const params = new URLSearchParams(location.search);
  const containerId = String(params.get("containerId") || "").trim();
  const code = String(params.get("code") || "").trim();
  if (!containerId || !code) return;

  const status = document.createElement("p");
  status.textContent = "正在与页面采集插件配对...";
  status.style.cssText = "font:14px/1.5 system-ui,sans-serif;color:#1f2937";
  document.body?.append(status);

  chrome.runtime.sendMessage(
    {
      type: "BROWSER_SESSION_PAIRING_PAGE_DETECTED",
      payload: { containerId, code },
    },
    (response) => {
      if (chrome.runtime.lastError) {
        status.textContent = "插件未安装或已失效。安装页面采集插件后刷新此页。";
        return;
      }
      if (!response?.ok) {
        status.textContent = response?.error || "配对失败，请回到插件重新创建容器。";
        return;
      }
      status.textContent = response.data?.registered
        ? "容器已配对。现在可以登录罗盘、千川或 buyin 页面。"
        : "容器已配对；工作台暂不可达，恢复后会自动登记。";
    }
  );
})();