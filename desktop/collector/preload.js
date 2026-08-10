const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("collectorTerminal", {
  getStatus: () => ipcRenderer.invoke("collector:get-status"),
  getSystemInfo: () => ipcRenderer.invoke("collector:get-system-info"),
  poll: () => ipcRenderer.invoke("collector:poll"),
  createSession: (input) => ipcRenderer.invoke("collector:create-session", input),
  startSessionLogin: (containerId) => ipcRenderer.invoke("collector:start-session-login", containerId),
  confirmSessionCategory: (containerId) => ipcRenderer.invoke("collector:confirm-session-category", containerId),
  openSession: (containerId) => ipcRenderer.invoke("collector:open-session", containerId),
  renameSession: (containerId, input) => ipcRenderer.invoke("collector:rename-session", containerId, input),
  deleteSession: (containerId) => ipcRenderer.invoke("collector:delete-session", containerId),
  openWorkbench: () => ipcRenderer.invoke("collector:open-workbench"),
  onStatus(callback) {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on("collector:status", listener);
    return () => ipcRenderer.removeListener("collector:status", listener);
  },
});
