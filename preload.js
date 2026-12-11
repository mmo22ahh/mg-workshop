const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desk', {
  isElectron: true,
  reveal: () => ipcRenderer.send('db:reveal'),
  getConnectionConfig: () => ipcRenderer.invoke('connection:get'),
  setConnectionConfig: (cfg) => ipcRenderer.invoke('connection:set', cfg),
  testServerUrl: (url) => ipcRenderer.invoke('connection:test', url),
  savePdf: (defaultName, opts) => ipcRenderer.invoke('pdf:save', defaultName, opts),
  getPrinters: () => ipcRenderer.invoke('app:getPrinters'),
  printHtml: (opts) => ipcRenderer.invoke('app:printHtml', opts),
  checkAppUpdates: (url) => ipcRenderer.invoke('app:checkUpdates', url),
  resetAppUpdates: () => ipcRenderer.invoke('app:resetUpdates'),
  notify: (title, body) => ipcRenderer.invoke('app:notify', title, body),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  htmlToPdfBase64: (html) => ipcRenderer.invoke('pdf:htmlToBase64', html),
});
