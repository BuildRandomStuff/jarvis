const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('jarvisWindow', {
  minimize: () => ipcRenderer.send('jarvis-window', 'minimize'),
  maximize: () => ipcRenderer.send('jarvis-window', 'maximize'),
  close: () => ipcRenderer.send('jarvis-window', 'close')
});
