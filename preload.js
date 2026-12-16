const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => {
  const fn = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
};

contextBridge.exposeInMainWorld('api', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (p) => ipcRenderer.invoke('settings:set', p),
  pickFolder: () => ipcRenderer.invoke('folder:pick'),
  openFolder: () => ipcRenderer.invoke('folder:open'),
  checkTools: () => ipcRenderer.invoke('tools:check'),
  pair: (hostPort, code) => ipcRenderer.invoke('adb:pair', { hostPort, code }),
  connect: (address) => ipcRenderer.invoke('adb:connect', { address }),
  unlock: (target, pin, wakeOnlyIfOff) => ipcRenderer.invoke('adb:unlock', { target, pin, wakeOnlyIfOff }),
  disconnect: () => ipcRenderer.invoke('adb:disconnect'),
  launch: (target, opts) => ipcRenderer.invoke('scrcpy:launch', { target, opts }),
  stop: () => ipcRenderer.invoke('scrcpy:stop'),
  updateScrcpy: () => ipcRenderer.invoke('update:scrcpy'),
  updateAdb: () => ipcRenderer.invoke('update:adb'),
  onLog: on('log'),
  onExit: on('scrcpy:exit'),
  onProgress: on('update:progress'),
});
