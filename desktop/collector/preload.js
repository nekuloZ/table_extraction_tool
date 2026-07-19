const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("collectorTerminal", {
  getStatus: () => ipcRenderer.invoke("collector:get-status"),
  poll: () => ipcRenderer.invoke("collector:poll"),
  openWorkbench: () => ipcRenderer.invoke("collector:open-workbench"),
  onStatus(callback) {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on("collector:status", listener);
    return () => ipcRenderer.removeListener("collector:status", listener);
  },
});
