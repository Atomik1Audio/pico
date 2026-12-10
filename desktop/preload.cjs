// Small bridge from the UI to the desktop shell (sandboxed preload).
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("atomikDesktop", {
  /** Makes the Windows playback device whose name matches the regex source the default. */
  setWindowsOutput: (pattern) => ipcRenderer.invoke("atomik:set-windows-output", String(pattern)),
});
