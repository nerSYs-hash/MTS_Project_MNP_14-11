const { contextBridge, ipcRenderer } = require('electron');

// Безопасный IPC мост между десктопной средой и веб-интерфейсом (включая выносные окна Кальки и Таймера Ready)
contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  hasExternalOverlays: true,
  platform: process.platform,
  getShellInfo: () => ipcRenderer.invoke('get-shell-info'),
  showNotification: (title, body) => {
    try {
      ipcRenderer.send('show-notification', { title, body });
    } catch (e) {
      console.warn('IPC showNotification error:', e);
    }
  },
  urmGetOsUser: () => ipcRenderer.invoke('urm-get-os-user'),
  urmSetNetworkPath: (folderPath) =>
    ipcRenderer.invoke('urm-set-network-path', { folderPath }),
  urmPublishUpdate: (payload) =>
    ipcRenderer.invoke('urm-publish-update', payload),
  urmSyncWrite: (folderPath, fileName, content) =>
    ipcRenderer.invoke('urm-sync-write', { folderPath, fileName, content }),
  urmSyncReadAll: (folderPath) =>
    ipcRenderer.invoke('urm-sync-read-all', { folderPath }),
  urmSyncDelete: (folderPath, fileName) =>
    ipcRenderer.invoke('urm-sync-delete', { folderPath, fileName }),

  // Выносные окна «Калька» за пределами главного окна
  kalkaSyncWindows: (payload) =>
    ipcRenderer.invoke('kalka-sync-windows', payload),
  onKalkaTrigger: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('kalka-triggered-from-overlay', handler);
    return () => ipcRenderer.removeListener('kalka-triggered-from-overlay', handler);
  },
  onKalkaStateChange: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('kalka-state-changed-from-overlay', handler);
    return () => ipcRenderer.removeListener('kalka-state-changed-from-overlay', handler);
  },
  kalkaOverlaySendAction: (payload) => {
    ipcRenderer.send('kalka-overlay-action', payload);
  },

  // Выносное окно «Таймер Ready» за пределами главного окна
  readyTimerSyncWindow: (payload) =>
    ipcRenderer.invoke('ready-timer-sync-window', payload),
  onReadyTimerAction: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('ready-timer-action-from-overlay', handler);
    return () => ipcRenderer.removeListener('ready-timer-action-from-overlay', handler);
  },
  readyTimerSendAction: (payload) => {
    ipcRenderer.send('ready-timer-overlay-action', payload);
  },

  // Выносное окно «Условия конкурентов» за пределами главного окна
  competitorsSyncWindow: (payload) =>
    ipcRenderer.invoke('competitors-sync-window', payload),
  onCompetitorsAction: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('competitors-action-from-overlay', handler);
    return () => ipcRenderer.removeListener('competitors-action-from-overlay', handler);
  },
  competitorsSendAction: (payload) => {
    ipcRenderer.send('competitors-overlay-action', payload);
  },

  // Получение живого состояния внутри выносных окон без перезагрузки
  onOverlayStatePush: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('overlay-state-push', handler);
    return () => ipcRenderer.removeListener('overlay-state-push', handler);
  },

  // Запрос актуального состояния сразу после загрузки выносного окна
  overlayRequestState: (payload) => {
    ipcRenderer.send('overlay-request-state', payload);
  },

  // Нативное перетаскивание выносных окон поверх всех мониторов Windows без сбоев -webkit-app-region
  overlayDragStart: (payload) => {
    ipcRenderer.send('overlay-drag-start', payload);
  },
  overlayDragMove: (payload) => {
    ipcRenderer.send('overlay-drag-move', payload);
  },
  overlayDragEnd: (payload) => {
    ipcRenderer.send('overlay-drag-end', payload);
  },
});
