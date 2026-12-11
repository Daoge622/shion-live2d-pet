'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('asteriskPet', {
  setIgnoreMouse: (ignore) => ipcRenderer.send('pet:ignore-mouse', Boolean(ignore)),
  openContextMenu: () => ipcRenderer.send('pet:context-menu'),
  startDrag: () => ipcRenderer.send('pet:start-drag'),
  scaleBy: (deltaY) => ipcRenderer.send('pet:scale-by', Number(deltaY) || 0),
  getSettings: () => ipcRenderer.invoke('pet:get-settings'),
  saveSettings: (patch) => ipcRenderer.send('pet:save-settings', patch),
  peekScreen: () => ipcRenderer.invoke('pet:peek-screen'),
  setAlwaysOnTop: (enabled) => ipcRenderer.send('pet:set-always-on-top', Boolean(enabled)),
  setClickThrough: (locked) => ipcRenderer.send('pet:set-click-through', Boolean(locked)),
  resetBounds: () => ipcRenderer.send('pet:reset-bounds'),
  requestQuit: () => ipcRenderer.send('pet:request-quit'),
  notifyReadyToQuit: () => ipcRenderer.send('pet:ready-to-quit'),
  onCommand: (cb) => {
    ipcRenderer.on('pet:command', (_ev, cmd) => cb(cmd));
  },
  onGlobalCursor: (cb) => {
    ipcRenderer.on('pet:global-cursor', (_ev, pos) => cb(pos));
  },
});
