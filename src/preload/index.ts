import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("poe2", {
  onOverlayState: (handler: (payload: unknown) => void) => {
    const listener = (_event: unknown, payload: unknown) => handler(payload);
    ipcRenderer.on("overlay:state", listener);
    return () => ipcRenderer.removeListener("overlay:state", listener);
  },
  onUiSettings: (handler: (payload: unknown) => void) => {
    const listener = (_event: unknown, payload: unknown) => handler(payload);
    ipcRenderer.on("ui:settings", listener);
    return () => ipcRenderer.removeListener("ui:settings", listener);
  },
  onMascotState: (handler: (payload: unknown) => void) => {
    const listener = (_event: unknown, payload: unknown) => handler(payload);
    ipcRenderer.on("mascot:state", listener);
    return () => ipcRenderer.removeListener("mascot:state", listener);
  },
  onUpdateState: (handler: (payload: unknown) => void) => {
    const listener = (_event: unknown, payload: unknown) => handler(payload);
    ipcRenderer.on("update:state", listener);
    return () => ipcRenderer.removeListener("update:state", listener);
  },
  closeOverlay: () => ipcRenderer.send("overlay:close"),
  openTrade: (url: string) => ipcRenderer.send("overlay:open-trade", url),
  research: (filters: unknown) => ipcRenderer.invoke("overlay:research", filters),
  setSearchMode: (mode: string) => ipcRenderer.invoke("overlay:set-search-mode", mode),
  relaxSearch: () => ipcRenderer.invoke("overlay:relax"),
  setSort: (sort: unknown) => ipcRenderer.invoke("overlay:set-sort", sort),
  setFontSize: (fontSize: string) => ipcRenderer.invoke("ui:set-font", fontSize),
  setListingDetails: (show: boolean) => ipcRenderer.invoke("ui:set-details", Boolean(show)),
  copyText: (text: string) => ipcRenderer.invoke("price:copy", text),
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
  getUiSettings: () => ipcRenderer.invoke("ui:get"),
  setMascotInteractive: (interactive: boolean) => ipcRenderer.send("mascot:interactive", Boolean(interactive)),
  openFullOverlay: () => ipcRenderer.send("mascot:open-overlay"),
  hideMascot: () => ipcRenderer.send("mascot:hide"),
  mascotHover: (hovering: boolean) => ipcRenderer.send("mascot:hover", Boolean(hovering)),
  installUpdate: () => ipcRenderer.invoke("update:install"),
  openUpdateDownload: () => ipcRenderer.send("update:open-download"),
  runValuable: () => ipcRenderer.invoke("valuable:run"),
  cancelValuable: () => ipcRenderer.send("valuable:cancel"),
  getValuableCache: () => ipcRenderer.invoke("valuable:cache"),
  onValuableProgress: (handler: (payload: unknown) => void) => {
    const listener = (_event: unknown, payload: unknown) => handler(payload);
    ipcRenderer.on("valuable:progress", listener);
    return () => ipcRenderer.removeListener("valuable:progress", listener);
  },
  addWatch: (input: unknown) => ipcRenderer.invoke("watch:add", input),
  addSellWatch: () => ipcRenderer.invoke("watch:add-sell"),
  getWatches: () => ipcRenderer.invoke("watch:list"),
  updateWatch: (id: string, patch: unknown) => ipcRenderer.invoke("watch:update", id, patch),
  deleteWatch: (id: string) => ipcRenderer.invoke("watch:delete", id),
  setWatchInterval: (minutes: number) => ipcRenderer.invoke("watch:interval", minutes),
  resumeWatches: () => ipcRenderer.invoke("watch:resume"),
  openWatchList: () => ipcRenderer.send("watch:open"),
  onWatches: (handler: (payload: unknown) => void) => {
    const listener = (_event: unknown, payload: unknown) => handler(payload);
    ipcRenderer.on("watch:state", listener);
    return () => ipcRenderer.removeListener("watch:state", listener);
  },
});
