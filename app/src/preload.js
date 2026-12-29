'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const handler = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('desktopApi', {
  getBootstrap: () => ipcRenderer.invoke('app:bootstrap'),
  rendererReady: () => ipcRenderer.invoke('app:renderer-ready'),
  updateSettings: (patch) =>
    ipcRenderer.invoke('settings:update', patch && typeof patch === 'object' ? patch : {}),
  setWindowMode: (mode) => ipcRenderer.invoke('window:set-mode', mode),
  setWindowPosition: (x, y) => ipcRenderer.invoke('window:set-position', { x, y }),
  setDragging: (active) => ipcRenderer.invoke('window:set-dragging', Boolean(active)),
  finishWindowDrag: () => ipcRenderer.invoke('window:finish-drag'),
  optimizeMemory: () => ipcRenderer.invoke('system:optimize-memory'),
  onState: (callback) => subscribe('app:state', callback),
  onWindowMode: (callback) => subscribe('window:mode', callback),
  onWindowModeSettled: (callback) => subscribe('window:mode-settled', callback),
});
