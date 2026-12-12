const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
  getAuthToken: () => ipcRenderer.invoke('auth:get-token'),
  setAuthToken: (token) => ipcRenderer.invoke('auth:set-token', token),
  clearAuthToken: () => ipcRenderer.invoke('auth:clear-token'),
  printWindow: () => ipcRenderer.invoke('app:print-window'),
  getDbConfigStatus: () => ipcRenderer.invoke('db:get-config-status'),
  updateMongoUri: (uri) => ipcRenderer.invoke('db:update-mongo-uri', uri),
  configureDbConnection: (payload) => ipcRenderer.invoke('db:configure-connection', payload),
  openExternalUrl: (url) => ipcRenderer.invoke('app:open-external', url),
  exportPdfFromHtml: (defaultFilename) => ipcRenderer.invoke('app:print-to-pdf', defaultFilename),
});
