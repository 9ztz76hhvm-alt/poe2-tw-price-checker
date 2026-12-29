import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("poe2", {
  onOverlayState: (handler: (payload: unknown) => void) => {
    const listener = (_event: unknown, payload: unknown) => handler(payload);
    ipcRenderer.on("overlay:state", listener);
    return () => ipcRenderer.removeListener("overlay:state", listener);
  },
  closeOverlay: () => ipcRenderer.send("overlay:close"),
  openTrade: (url: string) => ipcRenderer.send("overlay:open-trade", url),
  getSettingsState: () => ipcRenderer.invoke("settings:get"),
  saveSettings: (settings: unknown) => ipcRenderer.invoke("settings:save", settings),
  refreshData: () => ipcRenderer.invoke("settings:refresh-data"),
  checkText: (text: string) => ipcRenderer.invoke("settings:check-text", text),
  checkClipboard: () => ipcRenderer.invoke("settings:check-clipboard"),
  openLog: () => ipcRenderer.invoke("settings:open-log"),
});
