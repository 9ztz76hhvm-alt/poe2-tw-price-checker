import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("poe2", {
  onOverlayState: (handler: (payload: unknown) => void) => {
    const listener = (_event: unknown, payload: unknown) => handler(payload);
    ipcRenderer.on("overlay:state", listener);
    return () => ipcRenderer.removeListener("overlay:state", listener);
  },
  closeOverlay: () => ipcRenderer.send("overlay:close"),
  openTrade: (url: string) => ipcRenderer.send("overlay:open-trade", url),
  research: (filters: unknown) => ipcRenderer.invoke("overlay:research", filters),
  setSort: (sort: unknown) => ipcRenderer.invoke("overlay:set-sort", sort),
  openCurrencyPanel: () => ipcRenderer.send("currency:open"),
  getCurrencyPanel: (force?: boolean) => ipcRenderer.invoke("currency:get", Boolean(force)),
  onCurrencyPanel: (handler: (payload: unknown) => void) => {
    const listener = (_event: unknown, payload: unknown) => handler(payload);
    ipcRenderer.on("currency:state", listener);
    return () => ipcRenderer.removeListener("currency:state", listener);
  },
  getSettingsState: () => ipcRenderer.invoke("settings:get"),
  saveSettings: (settings: unknown) => ipcRenderer.invoke("settings:save", settings),
  refreshData: () => ipcRenderer.invoke("settings:refresh-data"),
  checkText: (text: string) => ipcRenderer.invoke("settings:check-text", text),
  checkClipboard: () => ipcRenderer.invoke("settings:check-clipboard"),
  openLog: () => ipcRenderer.invoke("settings:open-log"),
});
