'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('settingsApi', {
  onState: (cb) => ipcRenderer.on('state', (_e, s) => cb(s)),
  getState: () => ipcRenderer.invoke('settings:get'),
  patch: (p) => ipcRenderer.send('settings:patch', p),
  reset: () => ipcRenderer.send('settings:reset'),
  fitVideo: () => ipcRenderer.send('settings:fit-video'),
  moveToDisplay: (id) => ipcRenderer.send('settings:move-display', id),
  close: () => ipcRenderer.send('settings:close'),
  quit: () => ipcRenderer.send('app:quit'),
});
