const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  load: () => ipcRenderer.invoke('data:load'),
  save: (data) => ipcRenderer.invoke('data:save', data),
  info: () => ipcRenderer.invoke('app:info'),
  copy: (text) => ipcRenderer.invoke('clipboard:write', text),
  openLink: (link) => ipcRenderer.invoke('open:link', link),
  showInFolder: (p) => ipcRenderer.invoke('open:folder', p),
  attachDoc: (jobId) => ipcRenderer.invoke('doc:attach', jobId),
  pickPath: (folder) => ipcRenderer.invoke('doc:pick', folder),
  exportFile: (name, content) => ipcRenderer.invoke('file:export', { name, content }),
  importFile: () => ipcRenderer.invoke('file:import'),
  onNavigate: (cb) => ipcRenderer.on('navigate', (e, view) => cb(view))
});
