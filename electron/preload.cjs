const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('hdDesktop', {
  isDesktop: true,
  getLaunchFiles: () => ipcRenderer.invoke('hd:get-launch-files'),
  getFolderSiblings: (selectedUrl) => ipcRenderer.invoke('hd:get-folder-siblings', selectedUrl),
  openExternalPlayer: (selectedUrl) => ipcRenderer.invoke('hd:open-external-player', selectedUrl),
  openFileDialog: () => ipcRenderer.invoke('hd:open-file-dialog'),
  getUpdateInfo: () => ipcRenderer.invoke('hd:get-update-info'),
  checkUpdate: (customUrl) => ipcRenderer.invoke('hd:check-update', customUrl),
  applyUpdate: () => ipcRenderer.invoke('hd:apply-update'),
  resetWebUpdate: () => ipcRenderer.invoke('hd:reset-web-update'),
  onUpdateProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, info) => callback(info);
    ipcRenderer.on('hd:update-progress', handler);
    return () => ipcRenderer.removeListener('hd:update-progress', handler);
  },
  onOpenFiles: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, files) => callback(files);
    ipcRenderer.on('hd:open-files', handler);
    return () => ipcRenderer.removeListener('hd:open-files', handler);
  },
  setKeepAwake: (active) => {
    ipcRenderer.send('hd:keep-awake', Boolean(active));
  },
  minimizeWindow: () => {
    ipcRenderer.send('hd:minimize-window');
  },
  quitApp: () => {
    ipcRenderer.send('hd:quit-app');
  },
  getFfmpegStatus: () => ipcRenderer.invoke('hd:get-ffmpeg-status'),
  installFfmpeg: () => ipcRenderer.invoke('hd:install-ffmpeg'),
  onFfmpegProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, info) => callback(info);
    ipcRenderer.on('hd:ffmpeg-progress', handler);
    return () => ipcRenderer.removeListener('hd:ffmpeg-progress', handler);
  },
});
