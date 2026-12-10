'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('overlayApi', {
  onState: (cb) => ipcRenderer.on('state', (_e, s) => cb(s)),
  ready: () => ipcRenderer.send('overlay:ready'),
  setHit: (hit) => ipcRenderer.send('overlay:hit', !!hit),
  drag: (phase, mode) => ipcRenderer.send('overlay:drag', { phase, mode }),
  reportStream: (info) => ipcRenderer.send('overlay:stream', info),
  hide: () => ipcRenderer.send('overlay:hide'),
});
