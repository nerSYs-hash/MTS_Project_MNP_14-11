(() => {
const { app, BrowserWindow, shell, ipcMain, screen, Notification: ElectronNotification } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
// В Electron обычный require('fs') считает любой файл .asar виртуальной папкой (stats.isFile() === false).
// Для копирования, проверки размера и удаления самого файла update.asar на диске используем original-fs:
const origFs = (() => {
  try {
    return require('original-fs');
  } catch {
    return fs;
  }
})();

// Устанавливаем AppUserModelId для корректной работы системных Push-уведомлений Windows 10/11
if (process.platform === 'win32') {
  app.setAppUserModelId('ru.mts.mnp.urm');
}

let mainWindow = null;

const DEFAULT_URM_NETWORK_PATH =
  '\\\\msk.mts.ru\\MSK\\User\\Folders\\Homes\\iivanov.ADMSK\\MSK_Stats';
const LOCAL_TEST_URM_NETWORK_PATH = 'C:\\MTS_Test_Net';
const MIN_VALID_ASAR_SIZE_BYTES = 64 * 1024;
const ENABLE_TM_MODULE = false;

function getExecutableDir() {
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    return process.env.PORTABLE_EXECUTABLE_DIR;
  }
  if (process.env.PORTABLE_EXECUTABLE_FILE) {
    return path.dirname(process.env.PORTABLE_EXECUTABLE_FILE);
  }
  return path.dirname(process.execPath);
}

function compareSemver(a, b) {
  const parse = (v) =>
    String(v || '0.0.0')
      .trim()
      .replace(/^v/i, '')
      .split('.')
      .slice(0, 3)
      .map((part) => parseInt(part, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
  }
  return 0;
}

function compareAsarMeta(candidate, baseline) {
  if (!candidate) return -1;
  if (!baseline) return 1;
  const verCmp = compareSemver(candidate.version, baseline.version);
  if (verCmp !== 0) return verCmp;

  const candBt = Number(candidate.buildTime) || 0;
  const baseBt = Number(baseline.buildTime) || 0;
  if (candBt > 0 && baseBt > 0 && candBt !== baseBt) {
    return candBt > baseBt ? 1 : -1;
  }
  if (candBt > 0 && baseBt === 0) return 1;
  if (candBt === 0 && baseBt > 0) return -1;

  const candMt = Number(candidate.mtimeMs) || 0;
  const baseMt = Number(baseline.mtimeMs) || 0;
  if (candMt > 0 && baseMt > 0 && Math.abs(candMt - baseMt) > 2000) {
    return candMt > baseMt ? 1 : -1;
  }
  return 0;
}

function isValidAsarMagic(filePath) {
  let fd = null;
  try {
    fd = origFs.openSync(filePath, 'r');
    const header = Buffer.alloc(4);
    const bytesRead = origFs.readSync(fd, header, 0, 4, 0);
    return (
      bytesRead === 4 &&
      header[0] === 4 &&
      header[1] === 0 &&
      header[2] === 0 &&
      header[3] === 0
    );
  } catch {
    return false;
  } finally {
    if (fd !== null) {
      try {
        origFs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
}

function getBuiltInMeta() {
  let version = '3.0.0';
  let buildTime = 0;
  try {
    const pkgPath = path.join(__dirname, '../package.json');
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
      if (pkg.version) version = String(pkg.version).trim();
      if (pkg.buildTime) buildTime = Number(pkg.buildTime) || 0;
    }
  } catch {
    // ignore
  }
  try {
    const manifestPath = path.join(__dirname, '../manifest.json');
    if (fs.existsSync(manifestPath)) {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
      if (manifest.version) version = String(manifest.version).trim();
      if (manifest.buildTime) buildTime = Number(manifest.buildTime) || buildTime;
    }
  } catch {
    // ignore
  }
  return { version, buildTime, mtimeMs: 0 };
}

function inspectUpdateAsar(asarPath) {
  try {
    if (!asarPath || !origFs.existsSync(asarPath)) return null;
    const stat = origFs.statSync(asarPath);
    if (!stat.isFile() || stat.size < MIN_VALID_ASAR_SIZE_BYTES) return null;
    if (!isValidAsarMagic(asarPath)) return null;

    const nestedDistIndex = path.join(asarPath, 'dist', 'index.html');
    const rootIndex = path.join(asarPath, 'index.html');
    let entryPath = null;
    if (fs.existsSync(nestedDistIndex)) {
      const entryStat = fs.statSync(nestedDistIndex);
      if (entryStat && entryStat.size > 0) {
        entryPath = nestedDistIndex;
      }
    } else if (fs.existsSync(rootIndex)) {
      const entryStat = fs.statSync(rootIndex);
      if (entryStat && entryStat.size > 0) {
        entryPath = rootIndex;
      }
    }
    if (!entryPath) return null;

    let version = '0.0.0';
    let buildTime = 0;
    try {
      const pkgPath = path.join(asarPath, 'package.json');
      if (fs.existsSync(pkgPath)) {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
        if (pkg.version) version = String(pkg.version).trim();
        if (pkg.buildTime) buildTime = Number(pkg.buildTime) || 0;
      }
    } catch {
      // ignore
    }
    try {
      const manifestPath = path.join(asarPath, 'manifest.json');
      if (fs.existsSync(manifestPath)) {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
        if (manifest.version) version = String(manifest.version).trim();
        if (manifest.buildTime) buildTime = Number(manifest.buildTime) || buildTime;
      }
    } catch {
      // ignore
    }

    return {
      asarPath,
      entryPath,
      version,
      buildTime,
      size: stat.size,
      mtimeMs: stat.mtimeMs || 0,
      hasMainCjs: fs.existsSync(path.join(asarPath, 'electron', 'main.cjs')),
    };
  } catch {
    return null;
  }
}

function getNetworkConfigFilePath(userDataDir) {
  return path.join(userDataDir, 'urm_network_config.json');
}

function loadSavedNetworkFolderPath(userDataDir) {
  try {
    const cfgFile = getNetworkConfigFilePath(userDataDir);
    if (origFs.existsSync(cfgFile)) {
      const parsed = JSON.parse(origFs.readFileSync(cfgFile, 'utf-8'));
      if (parsed && typeof parsed.networkFolderPath === 'string' && parsed.networkFolderPath.trim()) {
        return parsed.networkFolderPath.trim();
      }
    }
  } catch {
    // ignore
  }
  return '';
}

function rememberNetworkFolderPath(folderPath) {
  try {
    const clean = String(folderPath || '').trim();
    if (!clean) return;
    const userDataDir = app.getPath('userData');
    origFs.mkdirSync(userDataDir, { recursive: true });
    origFs.writeFileSync(
      getNetworkConfigFilePath(userDataDir),
      JSON.stringify({ networkFolderPath: clean, updatedAt: Date.now() }, null, 2),
      'utf-8'
    );
  } catch {
    // ignore
  }
}

function resolveCandidateNetworkFolders(userDataDir) {
  const saved = loadSavedNetworkFolderPath(userDataDir);
  const candidates = [
    saved,
    DEFAULT_URM_NETWORK_PATH,
    LOCAL_TEST_URM_NETWORK_PATH,
  ].filter(Boolean);
  return [...new Set(candidates)];
}

function resolveAppIconPath(fileName, activeUpdateAsar) {
  const candidates = [];
  if (activeUpdateAsar) {
    candidates.push(path.join(activeUpdateAsar, fileName));
    candidates.push(path.join(activeUpdateAsar, 'public', fileName));
    candidates.push(path.join(activeUpdateAsar, 'dist', fileName));
  }
  candidates.push(path.join(__dirname, '../public', fileName));
  candidates.push(path.join(__dirname, '../dist', fileName));
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) return c;
    } catch {
      // ignore
    }
  }
  return path.join(__dirname, '../public', fileName);
}

/**
 * Двухступенчатая система обновления через 'update.asar' для portable MTC_MNP.exe:
 * 1. Автосинхронизация из сетевой папки УРМ (updates/update.asar и updates/version.json):
 *    если сетевая версия новее локальной — копирует update.asar рядом с .exe (или в userData/updates при отсутствии прав записи).
 * 2. Применение локального update.asar (рядом с .exe или в userData/updates):
 *    если архив валиден и его версия >= встроенной в .exe, загружает интерфейс из update.asar;
 *    при любой ошибке чтения безопасно откатывается на встроенный dist/index.html внутри .exe.
 */
function resolveStartupIndexHtml() {
  const defaultIndexPath = path.join(__dirname, '../dist/index.html');
  const builtInMeta = getBuiltInMeta();
  const exeDir = getExecutableDir();

  if (global.__MTS_DELEGATED_MAIN__ && global.__MTS_ACTIVE_UPDATE_ASAR__) {
    const delegatedAsar = global.__MTS_ACTIVE_UPDATE_ASAR__;
    const delegatedMeta = inspectUpdateAsar(delegatedAsar);
    if (delegatedMeta && compareSemver(delegatedMeta.version, builtInMeta.version) >= 0) {
      return {
        indexPath: delegatedMeta.entryPath,
        activeUpdateAsar: delegatedAsar,
        justAppliedUpdate: Boolean(global.__MTS_JUST_APPLIED_UPDATE__),
        builtVersion: builtInMeta.version,
        activeVersion: delegatedMeta.version,
        updateSource: global.__MTS_UPDATE_SOURCE__ || 'local',
        exeDir,
      };
    }
    return {
      indexPath: defaultIndexPath,
      activeUpdateAsar: null,
      justAppliedUpdate: false,
      builtVersion: builtInMeta.version,
      activeVersion: builtInMeta.version,
      updateSource: 'builtin',
      exeDir,
    };
  }

  let justAppliedUpdate = false;
  let updateSource = 'builtin';

  try {
    const userDataDir = app.getPath('userData');
    const userDataUpdatesDir = path.join(userDataDir, 'updates');
    const userDataUpdateAsar = path.join(userDataUpdatesDir, 'update.asar');
    const userDataActiveAsar = path.join(userDataUpdatesDir, 'active_update.asar');
    const legacyActiveAsar = path.join(userDataDir, 'active_update.asar');
    const pointerFile = path.join(userDataDir, 'active_update_path.txt');

    let savedPointerAsar = legacyActiveAsar;
    if (origFs.existsSync(pointerFile)) {
      try {
        const savedPath = origFs.readFileSync(pointerFile, 'utf-8').trim();
        if (savedPath && origFs.existsSync(savedPath)) {
          savedPointerAsar = savedPath;
        }
      } catch {
        // ignore
      }
    }

    const collectLocalCandidates = () => {
      const paths = [];
      const exeUpdatePath = path.join(exeDir, 'update.asar');
      if (origFs.existsSync(exeUpdatePath)) {
        paths.push(exeUpdatePath);
      }

      const rawDirs = [
        exeDir,
        path.dirname(process.execPath),
      ].filter(Boolean);
      for (const dir of [...new Set(rawDirs)]) {
        try {
          const isResourcesDir = path.basename(dir).toLowerCase() === 'resources';
          const filesInDir = origFs.readdirSync(dir);
          const extra = filesInDir
            .filter(
              (f) =>
                f.toLowerCase() !== 'update.asar' &&
                (/^update.*\.ass?ar$/i.test(f) ||
                  /^\d+\.\d+\.\d+.*\.ass?ar$/i.test(f) ||
                  (!isResourcesDir && /^app(\s*\(\d+\))?\.ass?ar$/i.test(f)))
            )
            .sort((a, b) => {
              try {
                return (
                  origFs.statSync(path.join(dir, b)).mtimeMs -
                  origFs.statSync(path.join(dir, a)).mtimeMs
                );
              } catch {
                return 0;
              }
            })
            .map((f) => path.join(dir, f));
          paths.push(...extra);
        } catch {
          // ignore
        }
      }

      paths.push(userDataUpdateAsar, userDataActiveAsar, savedPointerAsar, legacyActiveAsar);
      return [...new Set(paths)];
    };

    const findBestLocalMeta = () => {
      let best = builtInMeta;
      for (const p of collectLocalCandidates()) {
        const meta = inspectUpdateAsar(p);
        if (meta && compareAsarMeta(meta, best) > 0) {
          best = meta;
        }
      }
      return best;
    };

    // Ступень 1: Автосинхронизация из сетевой папки УРМ (updates/update.asar и/или updates/version.json)
    try {
      const currentBestLocal = findBestLocalMeta();
      const networkRoots = resolveCandidateNetworkFolders(userDataDir);

      for (const netRoot of networkRoots) {
        if (!origFs.existsSync(netRoot)) continue;

        const updatesSubdir = path.join(netRoot, 'updates');
        const remoteVersionJsonPath = path.join(updatesSubdir, 'version.json');
        const remoteUpdatesAsar = path.join(updatesSubdir, 'update.asar');
        const remoteRootAsar = path.join(netRoot, 'update.asar');
        const remoteAsarPath = origFs.existsSync(remoteUpdatesAsar)
          ? remoteUpdatesAsar
          : origFs.existsSync(remoteRootAsar)
          ? remoteRootAsar
          : null;

        if (!remoteAsarPath) continue;

        let shouldSyncFromNetwork = true;
        if (origFs.existsSync(remoteVersionJsonPath)) {
          try {
            const verObj = JSON.parse(origFs.readFileSync(remoteVersionJsonPath, 'utf-8'));
            if (verObj && verObj.version) {
              const jsonMeta = {
                version: String(verObj.version).trim(),
                buildTime: Number(verObj.buildTime) || 0,
                mtimeMs: 0,
              };
              if (compareAsarMeta(jsonMeta, currentBestLocal) <= 0) {
                shouldSyncFromNetwork = false;
              }
            }
          } catch {
            // если version.json повреждён, проверяем сам update.asar
          }
        }

        if (!shouldSyncFromNetwork) continue;

        const remoteMeta = inspectUpdateAsar(remoteAsarPath);
        if (!remoteMeta) continue;
        if (compareAsarMeta(remoteMeta, currentBestLocal) <= 0) continue;

        // Сетевая версия новее локальной — копируем update.asar рядом с .exe или в userData/updates
        let copiedOk = false;
        const exeTargetPath = path.join(exeDir, 'update.asar');
        try {
          const tmpExeTarget = path.join(exeDir, `update.tmp.${Date.now()}.asar`);
          origFs.copyFileSync(remoteAsarPath, tmpExeTarget);
          if (origFs.existsSync(exeTargetPath)) {
            origFs.unlinkSync(exeTargetPath);
          }
          origFs.renameSync(tmpExeTarget, exeTargetPath);
          copiedOk = true;
        } catch {
          try {
            origFs.mkdirSync(userDataUpdatesDir, { recursive: true });
            const tmpUserTarget = path.join(userDataUpdatesDir, `update.tmp.${Date.now()}.asar`);
            origFs.copyFileSync(remoteAsarPath, tmpUserTarget);
            if (origFs.existsSync(userDataUpdateAsar)) {
              origFs.unlinkSync(userDataUpdateAsar);
            }
            origFs.renameSync(tmpUserTarget, userDataUpdateAsar);
            copiedOk = true;
          } catch (copyErr) {
            console.warn('Не удалось скопировать сетевой update.asar:', copyErr);
          }
        }

        if (copiedOk) {
          updateSource = 'network';
          break;
        }
      }
    } catch (netErr) {
      console.warn('Ошибка автосинхронизации update.asar из сетевой папки:', netErr);
    }

    // Ступень 2: Поиск и безопасное применение локального update.asar (>= встроенной версии)
    let chosenCandidate = null;
    for (const candidatePath of collectLocalCandidates()) {
      const meta = inspectUpdateAsar(candidatePath);
      if (!meta) continue;
      const semverCmp = compareSemver(meta.version, builtInMeta.version);
      if (semverCmp < 0) continue;
      if (
        semverCmp === 0 &&
        builtInMeta.buildTime > 0 &&
        meta.buildTime > 0 &&
        meta.buildTime < builtInMeta.buildTime
      ) {
        continue;
      }

      if (!chosenCandidate || compareAsarMeta(meta, chosenCandidate) > 0) {
        chosenCandidate = meta;
      }
    }

    if (chosenCandidate) {
      let runtimeAsarPath = chosenCandidate.asarPath;
      const isAlreadyCachedActive =
        path.resolve(chosenCandidate.asarPath) === path.resolve(userDataActiveAsar) ||
        path.resolve(chosenCandidate.asarPath) === path.resolve(savedPointerAsar) ||
        path.resolve(chosenCandidate.asarPath) === path.resolve(legacyActiveAsar);

      if (!isAlreadyCachedActive) {
        const existingActiveMeta = inspectUpdateAsar(userDataActiveAsar);
        const alreadySameCached =
          existingActiveMeta &&
          existingActiveMeta.size === chosenCandidate.size &&
          existingActiveMeta.version === chosenCandidate.version &&
          existingActiveMeta.buildTime === chosenCandidate.buildTime;

        if (alreadySameCached) {
          runtimeAsarPath = userDataActiveAsar;
        } else {
          try {
            origFs.mkdirSync(userDataUpdatesDir, { recursive: true });
            let targetDest = userDataActiveAsar;
            try {
              if (origFs.existsSync(targetDest)) {
                origFs.unlinkSync(targetDest);
              }
              origFs.copyFileSync(chosenCandidate.asarPath, targetDest);
            } catch {
              targetDest = path.join(userDataUpdatesDir, `active_update_${Date.now()}.asar`);
              origFs.copyFileSync(chosenCandidate.asarPath, targetDest);
            }
            runtimeAsarPath = targetDest;
            justAppliedUpdate = true;
            if (updateSource === 'builtin') {
              updateSource = 'local';
            }
            try {
              origFs.writeFileSync(pointerFile, runtimeAsarPath, 'utf-8');
            } catch {
              // ignore
            }
          } catch {
            runtimeAsarPath = chosenCandidate.asarPath;
          }
        }
      } else if (updateSource === 'builtin') {
        updateSource = 'local';
      }

      const verifiedRuntimeMeta = inspectUpdateAsar(runtimeAsarPath);
      if (verifiedRuntimeMeta) {
        return {
          indexPath: verifiedRuntimeMeta.entryPath,
          activeUpdateAsar: runtimeAsarPath,
          justAppliedUpdate,
          builtVersion: builtInMeta.version,
          activeVersion: verifiedRuntimeMeta.version,
          updateSource,
          exeDir,
        };
      }
    }

    // Если встроенная версия новее старых кешей — очищаем устаревший кеш active_update.asar
    try {
      if (origFs.existsSync(pointerFile)) origFs.unlinkSync(pointerFile);
      if (origFs.existsSync(userDataActiveAsar)) origFs.unlinkSync(userDataActiveAsar);
      if (origFs.existsSync(legacyActiveAsar)) origFs.unlinkSync(legacyActiveAsar);
    } catch {
      // ignore cleanup lock
    }
  } catch (err) {
    console.warn('Ошибка при проверке автоматического обновления update.asar:', err);
  }

  return {
    indexPath: defaultIndexPath,
    activeUpdateAsar: null,
    justAppliedUpdate: false,
    builtVersion: builtInMeta.version,
    activeVersion: builtInMeta.version,
    updateSource: 'builtin',
    exeDir,
  };
}

const startupResolution = resolveStartupIndexHtml();

// Полное самообновление ядра Electron через update.asar:
// если update.asar новее/валиден и содержит свой electron/main.cjs — передаём управление ему!
if (!global.__MTS_DELEGATED_MAIN__ && startupResolution.activeUpdateAsar) {
  const updatedMainCjs = path.join(startupResolution.activeUpdateAsar, 'electron', 'main.cjs');
  if (fs.existsSync(updatedMainCjs) && path.resolve(updatedMainCjs) !== path.resolve(__filename)) {
    try {
      global.__MTS_DELEGATED_MAIN__ = true;
      global.__MTS_ACTIVE_UPDATE_ASAR__ = startupResolution.activeUpdateAsar;
      global.__MTS_JUST_APPLIED_UPDATE__ = startupResolution.justAppliedUpdate;
      global.__MTS_UPDATE_SOURCE__ = startupResolution.updateSource;
      require(updatedMainCjs);
      return;
    } catch (delegateErr) {
      global.__MTS_DELEGATED_MAIN__ = false;
      global.__MTS_ACTIVE_UPDATE_ASAR__ = null;
      console.warn('Не удалось запустить main.cjs из update.asar, работаем на встроенном ядре:', delegateErr);
    }
  }
}

function createWindow() {
  const { indexPath: targetIndexPath, activeUpdateAsar, justAppliedUpdate } = startupResolution;

  const iconFileName = process.platform === 'win32' ? 'favicon.ico' : 'pwa-512x512.png';
  const windowIconPath = resolveAppIconPath(iconFileName, activeUpdateAsar);

  const preloadPath = getOverlayPreloadPath();

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 640,
    title: 'МТС_MNP_3.0.0',
    icon: windowIconPath,
    backgroundColor: '#F4F5F7',
    webPreferences: {
      preload: preloadPath,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
    },
    autoHideMenuBar: true,
  });

  // Внешние http/https ссылки открываем в браузере, а внутренние about:blank окна виджетов — без рамки поверх всех окон
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!ENABLE_TM_MODULE && url && /detachedWidget=tm|tm_scripts|tmWorkspace|\/tm(?:\?|#|$)/i.test(url)) {
      return { action: 'deny' };
    }
    if (!url || url === 'about:blank') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          frame: false,
          thickFrame: false,
          transparent: true,
          backgroundColor: '#00000000',
          autoHideMenuBar: true,
          alwaysOnTop: true,
          skipTaskbar: true,
          hasShadow: false,
          webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
          },
        },
      };
    }
    if (!url.startsWith('about:') && !url.startsWith('javascript:')) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    // Загружаем актуальный index.html (из автообновления update.asar или встроенный)
    const fallbackIndexPath = path.join(__dirname, '../dist/index.html');
    const loadOptions = justAppliedUpdate ? { query: { updated: '1' } } : undefined;

    mainWindow.loadFile(targetIndexPath, loadOptions).catch(() => {
      mainWindow.loadFile(fallbackIndexPath).catch(() => {
        mainWindow.loadURL('http://localhost:3000');
      });
    });
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
    closeAllExternalOverlayWindows();
  });
}

// IPC обработчик нативных уведомлений Electron (работает даже при свернутом окне)
ipcMain.on('show-notification', (event, { title, body }) => {
  try {
    if (ElectronNotification.isSupported()) {
      const notif = new ElectronNotification({
        title: title || 'МТС MNP | Требуется звонок',
        body: body || '',
        icon: resolveAppIconPath('pwa-192x192.png', startupResolution.activeUpdateAsar),
        urgency: 'critical',
      });
      notif.on('click', () => {
        if (mainWindow) {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.focus();
        }
      });
      notif.show();
    }
  } catch (err) {
    console.warn('Ошибка отображения системного уведомления Electron:', err);
  }
});

// IPC обработчики бесконтактной передачи статистики в сетевую папку УРМ
ipcMain.handle('urm-get-os-user', async () => {
  try {
    const info = os.userInfo();
    return {
      username: info.username || process.env.USERNAME || '',
      hostname: os.hostname() || '',
    };
  } catch {
    return {
      username: process.env.USERNAME || '',
      hostname: '',
    };
  }
});

ipcMain.handle('urm-set-network-path', async (_event, { folderPath }) => {
  try {
    const clean = String(folderPath || '').trim();
    if (!clean) {
      return { ok: false, error: 'Путь пуст' };
    }
    rememberNetworkFolderPath(clean);
    return { ok: true, folderPath: clean };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
});

ipcMain.handle('urm-publish-update', async (_event, { folderPath, base64Data, version, buildTime }) => {
  try {
    const userDataDir = app.getPath('userData');
    const cleanFolder = String(
      folderPath || loadSavedNetworkFolderPath(userDataDir) || DEFAULT_URM_NETWORK_PATH
    ).trim();

    if (!cleanFolder) {
      return { ok: false, error: 'Не указан путь к сетевой папке' };
    }
    if (!origFs.existsSync(cleanFolder)) {
      return { ok: false, error: `Сетевая папка недоступна или не найдена: ${cleanFolder}` };
    }

    rememberNetworkFolderPath(cleanFolder);

    let asarBuffer = null;
    if (typeof base64Data === 'string' && base64Data.length > 0) {
      asarBuffer = Buffer.from(base64Data, 'base64');
    } else {
      const exeDir = getExecutableDir();
      const candidateFiles = [
        path.join(exeDir, 'update.asar'),
        startupResolution.activeUpdateAsar,
        path.join(userDataDir, 'updates', 'update.asar'),
        path.join(__dirname, '../public/update.asar'),
        path.join(__dirname, '../dist/update.asar'),
        process.resourcesPath ? path.join(process.resourcesPath, 'app.asar') : null,
      ].filter(Boolean);

      for (const candidate of candidateFiles) {
        try {
          if (origFs.existsSync(candidate)) {
            const st = origFs.statSync(candidate);
            if (st.isFile() && st.size > MIN_VALID_ASAR_SIZE_BYTES && isValidAsarMagic(candidate)) {
              asarBuffer = origFs.readFileSync(candidate);
              break;
            }
          }
        } catch {
          // try next candidate
        }
      }
    }

    if (
      !asarBuffer ||
      asarBuffer.length < MIN_VALID_ASAR_SIZE_BYTES ||
      asarBuffer[0] !== 4 ||
      asarBuffer[1] !== 0 ||
      asarBuffer[2] !== 0 ||
      asarBuffer[3] !== 0
    ) {
      return {
        ok: false,
        error: 'Не найден корректный бинарный файл update.asar для публикации',
      };
    }

    const updatesDir = path.join(cleanFolder, 'updates');
    origFs.mkdirSync(updatesDir, { recursive: true });

    const targetAsarPath = path.join(updatesDir, 'update.asar');
    const tmpPath = path.join(updatesDir, `update.tmp.${Date.now()}.asar`);
    try {
      origFs.writeFileSync(tmpPath, asarBuffer);
      if (origFs.existsSync(targetAsarPath)) {
        origFs.unlinkSync(targetAsarPath);
      }
      origFs.renameSync(tmpPath, targetAsarPath);
    } catch {
      try {
        if (origFs.existsSync(tmpPath)) origFs.unlinkSync(tmpPath);
      } catch {
        // ignore
      }
      origFs.writeFileSync(targetAsarPath, asarBuffer);
    }

    const builtMeta = getBuiltInMeta();
    const publishedMeta = inspectUpdateAsar(targetAsarPath);
    const effectiveVersion =
      (publishedMeta && publishedMeta.version && publishedMeta.version !== '0.0.0'
        ? publishedMeta.version
        : null) ||
      String(version || builtMeta.version || '3.0.0').trim();
    const effectiveBuildTime =
      (publishedMeta && publishedMeta.buildTime) ||
      Number(buildTime) ||
      Date.now();

    const versionJsonPath = path.join(updatesDir, 'version.json');
    origFs.writeFileSync(
      versionJsonPath,
      JSON.stringify(
        {
          version: effectiveVersion,
          buildTime: effectiveBuildTime,
          sizeBytes: asarBuffer.length,
          updatedAt: Date.now(),
        },
        null,
        2
      ),
      'utf-8'
    );

    return {
      ok: true,
      targetPath: targetAsarPath,
      versionPath: versionJsonPath,
      sizeBytes: asarBuffer.length,
      version: effectiveVersion,
    };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
});

ipcMain.handle('urm-sync-write', async (_event, { folderPath, fileName, content }) => {
  try {
    if (!folderPath || typeof folderPath !== 'string') {
      return { ok: false, error: 'Не указан путь к сетевой папке' };
    }
    const safeFileName = String(fileName || 'stat_operator.mtsstat').replace(/[^a-zA-Z0-9а-яА-ЯёЁ_.-]/g, '_');
    const cleanFolder = folderPath.trim();
    if (!origFs.existsSync(cleanFolder)) {
      return { ok: false, error: `Папка недоступна или не найдена: ${cleanFolder}` };
    }
    rememberNetworkFolderPath(cleanFolder);
    const targetFile = path.join(cleanFolder, safeFileName);
    origFs.writeFileSync(targetFile, String(content || ''), 'utf-8');
    return { ok: true, filePath: targetFile, timestamp: Date.now() };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
});

ipcMain.handle('urm-sync-read-all', async (_event, { folderPath }) => {
  try {
    if (!folderPath || typeof folderPath !== 'string') {
      return { ok: false, error: 'Не указан путь к сетевой папке', files: [] };
    }
    const cleanFolder = folderPath.trim();
    if (!origFs.existsSync(cleanFolder)) {
      return { ok: false, error: `Папка недоступна или не найдена: ${cleanFolder}`, files: [] };
    }
    rememberNetworkFolderPath(cleanFolder);
    const entries = origFs.readdirSync(cleanFolder);
    const statFiles = entries.filter((f) => {
      const lower = String(f).toLowerCase();
      return lower.endsWith('.mtsstat') || (f.startsWith('stat_') && lower.endsWith('.json'));
    });
    const results = [];
    for (const fName of statFiles) {
      try {
        const fullPath = path.join(cleanFolder, fName);
        const stat = origFs.statSync(fullPath);
        if (stat.isFile() && stat.size > 0 && stat.size < 10 * 1024 * 1024) {
          const text = origFs.readFileSync(fullPath, 'utf-8');
          results.push({
            fileName: fName,
            name: fName,
            content: text,
            mtimeMs: stat.mtimeMs || Date.now(),
          });
        }
      } catch {
        // пропускаем заблокированный в данный момент файл
      }
    }
    return { ok: true, files: results, timestamp: Date.now() };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err), files: [] };
  }
});

ipcMain.handle('urm-sync-delete', async (_event, { folderPath, fileName }) => {
  try {
    if (!folderPath || typeof folderPath !== 'string') {
      return { ok: false, error: 'Не указан путь к сетевой папке' };
    }
    if (!fileName || typeof fileName !== 'string') {
      return { ok: false, error: 'Не указано имя файла для удаления' };
    }
    const cleanFolder = path.resolve(folderPath.trim());
    if (!origFs.existsSync(cleanFolder)) {
      return { ok: false, error: `Папка недоступна или не найдена: ${cleanFolder}` };
    }
    rememberNetworkFolderPath(cleanFolder);
    const baseName = path.basename(fileName.trim());
    const safeFileName = baseName.replace(/[^a-zA-Z0-9а-яА-ЯёЁ_.-]/g, '_');
    if (!safeFileName || safeFileName === '.' || safeFileName === '..') {
      return { ok: false, error: 'Недопустимое имя файла' };
    }
    const targetFile = path.resolve(cleanFolder, safeFileName);
    if (!targetFile.startsWith(cleanFolder + path.sep)) {
      return { ok: false, error: 'Доступ запрещён' };
    }
    if (origFs.existsSync(targetFile)) {
      const stat = origFs.statSync(targetFile);
      if (stat.isFile()) {
        origFs.unlinkSync(targetFile);
      }
    }
    return { ok: true, fileName: safeFileName, timestamp: Date.now() };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// ВЫНОСНЫЕ ОКНА ЗА ПРЕДЕЛАМИ РАБОЧЕГО ОКНА ПРИЛОЖЕНИЯ: «КАЛЬКА» И «ТАЙМЕР READY»
// ══════════════════════════════════════════════════════════════════════════════
const kalkaOverlayWindows = new Map(); // id -> { win, loaded, suppressBoundsEvent, target, index }
let kalkaControlWin = null;
let kalkaControlLoaded = false;
let latestKalkaPayload = { isOpen: false, zones: [], displayMode: 'setup' };

let readyTimerWin = null;
let readyTimerLoaded = false;
let latestReadyTimerPayload = null;

let competitorsWin = null;
let competitorsLoaded = false;
let lastCompetitorsPos = null;
let competitorsClosingProgrammatically = false;
let latestCompetitorsPayload = { isOpen: false, isDetached: false };

// Глобальный слушатель кликов мыши Windows (user32.dll GetAsyncKeyState),
// позволяющий окнам Кальки в режиме «Прозрачный» иметь setIgnoreMouseEvents(true)
// и 100% нативно прожимать любую кнопку под калькой (как в чужих программах, так и в нашей)
let win32MouseProc = null;
const lastKalkaTriggerAtByZone = new Map();

function triggerKalkaZoneSignal(zoneId, target) {
  if (!zoneId || !target) return;
  const now = Date.now();
  const prevAt = lastKalkaTriggerAtByZone.get(zoneId) || 0;
  if (now - prevAt < 210) return;
  lastKalkaTriggerAtByZone.set(zoneId, now);

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('kalka-triggered-from-overlay', {
      id: zoneId,
      zoneId,
      target,
    });
  }

  const entry = kalkaOverlayWindows.get(zoneId);
  if (entry && entry.win && !entry.win.isDestroyed() && entry.loaded) {
    entry.win.webContents.send('overlay-state-push', {
      kind: 'kalka-stamp',
      id: zoneId,
    });
  }
}

function isPointInsideWin(win, pt) {
  if (!win || win.isDestroyed() || !win.isVisible()) return false;
  try {
    const b = win.getBounds();
    return pt.x >= b.x && pt.x <= b.x + b.width && pt.y >= b.y && pt.y <= b.y + b.height;
  } catch {
    return false;
  }
}

function handleGlobalLeftMouseDown() {
  if (latestKalkaPayload.displayMode !== 'transparent') return;
  if (kalkaOverlayWindows.size === 0) return;
  try {
    const pt = screen.getCursorScreenPoint();
    // Не срабатываем, если клик пришелся по окну управления Калькой, Таймера Ready или Условий конкурентов
    if (
      isPointInsideWin(kalkaControlWin, pt) ||
      isPointInsideWin(readyTimerWin, pt) ||
      isPointInsideWin(competitorsWin, pt)
    ) {
      return;
    }
    for (const [zoneId, entry] of kalkaOverlayWindows.entries()) {
      if (isPointInsideWin(entry.win, pt)) {
        const zoneObj =
          (latestKalkaPayload.zones || []).find((z) => z.id === zoneId) || entry;
        triggerKalkaZoneSignal(zoneId, zoneObj.target || 'timer');
      }
    }
  } catch {
    // ignore
  }
}

function stopWin32MouseHook() {
  if (win32MouseProc) {
    try {
      win32MouseProc.kill();
    } catch {
      // ignore
    }
    win32MouseProc = null;
  }
}

function ensureWin32MouseHook() {
  if (process.platform !== 'win32') return;
  if (win32MouseProc) return;
  try {
    const psScript = [
      '$code = @"',
      'using System;',
      'using System.Runtime.InteropServices;',
      'public class MtsUrmMouse {',
      '  [DllImport("user32.dll")]',
      '  public static extern short GetAsyncKeyState(int vKey);',
      '}',
      '"@',
      'Add-Type -TypeDefinition $code -ErrorAction Stop',
      '[Console]::Out.WriteLine("READY")',
      '[Console]::Out.Flush()',
      '$wasDown = $false',
      'while ($true) {',
      '  $st = [MtsUrmMouse]::GetAsyncKeyState(1)',
      '  $down = ($st -band 0x8000) -ne 0',
      '  if ($down -and -not $wasDown) {',
      '    [Console]::Out.WriteLine("LCLICK")',
      '    [Console]::Out.Flush()',
      '  }',
      '  $wasDown = $down',
      '  Start-Sleep -Milliseconds 16',
      '}',
    ].join('\r\n');

    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    const winRoot = process.env.SystemRoot || 'C:\\Windows';
    const fullPsPath = path.join(winRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const psExe = origFs.existsSync(fullPsPath) ? fullPsPath : 'powershell.exe';

    const proc = spawn(
      psExe,
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
    );

    win32MouseProc = proc;
    let buf = '';
    proc.stdout.on('data', (chunk) => {
      buf += chunk.toString();
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() || '';
      for (const line of lines) {
        if (line.trim() === 'LCLICK') {
          handleGlobalLeftMouseDown();
        }
      }
    });
    proc.on('exit', () => {
      if (win32MouseProc === proc) {
        win32MouseProc = null;
      }
    });
    proc.on('error', () => {
      if (win32MouseProc === proc) {
        win32MouseProc = null;
      }
    });
  } catch {
    win32MouseProc = null;
  }
}

let cachedOverlayRuntimeDir = null;
let cachedDiskPreloadPath = null;
let lastKalkaControlPos = null;
let lastReadyTimerPos = null;
let activeOverlayDrag = null; // { win, kind, zoneId, startCursor, startBounds }

function ensureOverlayRuntimeDir() {
  if (cachedOverlayRuntimeDir && origFs.existsSync(cachedOverlayRuntimeDir)) {
    return cachedOverlayRuntimeDir;
  }
  const baseDir = (() => {
    try {
      return app.getPath('userData');
    } catch {
      return os.tmpdir();
    }
  })();
  const dir = path.join(baseDir, 'mts_overlays');
  try {
    if (!origFs.existsSync(dir)) {
      origFs.mkdirSync(dir, { recursive: true });
    }
    cachedOverlayRuntimeDir = dir;
  } catch {
    const fallback = path.join(os.tmpdir(), 'mts_mnp_overlays');
    try {
      if (!origFs.existsSync(fallback)) {
        origFs.mkdirSync(fallback, { recursive: true });
      }
      cachedOverlayRuntimeDir = fallback;
    } catch {
      cachedOverlayRuntimeDir = baseDir;
    }
  }
  return cachedOverlayRuntimeDir;
}

function getOverlayPreloadPath() {
  // Загружаем preload.cjs напрямую из активного .asar (без записи .cjs в %APPDATA%, которую часто блокируют корпоративные политики/AppLocker)
  try {
    if (startupResolution.activeUpdateAsar) {
      const candidate = path.join(startupResolution.activeUpdateAsar, 'electron', 'preload.cjs');
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
  } catch {
    // ignore
  }
  return path.join(__dirname, 'preload.cjs');
}

function writeOverlayHtmlFile(fileName, htmlContent) {
  const dir = ensureOverlayRuntimeDir();
  const fullPath = path.join(dir, fileName);
  origFs.writeFileSync(fullPath, htmlContent, 'utf-8');
  return fullPath;
}

function loadOverlayWindowContent(win, fileName, htmlContent, query) {
  const fallbackToDataUrl = () => {
    if (!win || win.isDestroyed()) return;
    try {
      const dataUrl = 'data:text/html;charset=utf-8,' + encodeURIComponent(htmlContent);
      win.loadURL(dataUrl).catch(() => {});
    } catch {
      // ignore
    }
  };
  try {
    const htmlPath = writeOverlayHtmlFile(fileName, htmlContent);
    const p = query ? win.loadFile(htmlPath, { query }) : win.loadFile(htmlPath);
    if (p && typeof p.catch === 'function') {
      p.catch(() => fallbackToDataUrl());
    }
  } catch {
    fallbackToDataUrl();
  }
}

function configureFramelessOverlayWindow(win) {
  try { win.setMenu(null); } catch {}
  try { win.setMenuBarVisibility(false); } catch {}
  try { win.setAlwaysOnTop(true, 'screen-saver'); } catch {
    try { win.setAlwaysOnTop(true); } catch {}
  }
  try { win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch {}
}

function clampPositionToDisplays(x, y, width, height) {
  try {
    const displays = screen.getAllDisplays();
    const cx = x + Math.round(width / 2);
    const cy = y + Math.round(height / 2);
    const insideAny = displays.some((d) => {
      const wa = d.workArea;
      return cx >= wa.x - 40 && cx <= wa.x + wa.width + 40 && cy >= wa.y - 20 && cy <= wa.y + wa.height + 40;
    });
    if (insideAny) {
      return { x: Math.round(x), y: Math.round(y) };
    }
    const primary = screen.getPrimaryDisplay().workArea;
    return {
      x: Math.round(Math.max(primary.x + 12, Math.min(primary.x + primary.width - width - 12, x))),
      y: Math.round(Math.max(primary.y + 12, Math.min(primary.y + primary.height - height - 12, y))),
    };
  } catch {
    return { x: Math.round(x), y: Math.round(y) };
  }
}

function resolveOverlayWindowByTarget(kind, zoneId) {
  if (kind === 'ready-timer') return readyTimerWin;
  if (kind === 'competitors') return competitorsWin;
  if (kind === 'kalka-control') return kalkaControlWin;
  if (kind === 'kalka-zone' && zoneId) {
    const entry = kalkaOverlayWindows.get(zoneId);
    return entry ? entry.win : null;
  }
  return null;
}

function closeAllExternalOverlayWindows() {
  stopWin32MouseHook();
  activeOverlayDrag = null;
  for (const entry of kalkaOverlayWindows.values()) {
    if (entry.win && !entry.win.isDestroyed()) {
      entry.win.close();
    }
  }
  kalkaOverlayWindows.clear();
  if (kalkaControlWin && !kalkaControlWin.isDestroyed()) {
    kalkaControlWin.close();
  }
  kalkaControlWin = null;
  kalkaControlLoaded = false;
  if (readyTimerWin && !readyTimerWin.isDestroyed()) {
    readyTimerWin.close();
  }
  readyTimerWin = null;
  readyTimerLoaded = false;
  if (competitorsWin && !competitorsWin.isDestroyed()) {
    competitorsClosingProgrammatically = true;
    competitorsWin.close();
  }
  competitorsWin = null;
  competitorsLoaded = false;
}

function buildKalkaZoneHtml() {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; user-select: none; font-family: 'Segoe UI', system-ui, sans-serif; }
  html, body { width: 100%; height: 100%; overflow: hidden; background: transparent; }
  #box {
    width: 100%;
    height: 100%;
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    transition: background 0.12s, border-color 0.12s;
  }
  .mode-setup {
    border-radius: 12px;
    background: rgba(255, 255, 255, 0.88);
    border: 2px dashed #0077FF;
    cursor: grab;
  }
  .mode-setup:active {
    cursor: grabbing;
  }
  .mode-transparent {
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.02);
    border: 1.5px solid rgba(0, 119, 255, 0.28);
  }
  .mode-transparent.stamped {
    background: rgba(0, 119, 255, 0.22) !important;
    border: 2px solid rgba(0, 119, 255, 0.85) !important;
  }
  .title {
    font-size: 11px;
    font-weight: 700;
    color: #1D2023;
    pointer-events: none;
    text-align: center;
    line-height: 1.15;
    padding: 0 4px;
  }
  .ghost-badge {
    position: absolute;
    top: 2px;
    left: 5px;
    font-size: 9px;
    font-weight: 700;
    color: rgba(0, 119, 255, 0.55);
    pointer-events: none;
  }
  .resize-grip {
    position: absolute;
    right: 2px;
    bottom: 2px;
    width: 15px;
    height: 15px;
    border-radius: 4px;
    background: rgba(0, 119, 255, 0.26);
    cursor: nwse-resize;
  }
  .resize-grip:hover {
    background: rgba(0, 119, 255, 0.5);
  }
</style>
</head>
<body>
  <div id="box" class="mode-setup">
    <div id="ghostBadge" class="ghost-badge" style="display:none;">1</div>
    <div id="label" class="title">1 • Таймер</div>
    <div id="resizeGrip" class="resize-grip" title="Потяните для изменения размера кальки"></div>
  </div>
  <script>
    const TARGET_NAMES = { calls: 'Звонки', saved: 'Сохранение', timer: 'Таймер' };
    const urlParams = new URLSearchParams(window.location.search);
    let currentState = { id: urlParams.get('zoneId') || '', index: 0, target: 'timer', displayMode: 'setup' };
    const box = document.getElementById('box');
    const label = document.getElementById('label');
    const ghostBadge = document.getElementById('ghostBadge');
    const resizeGrip = document.getElementById('resizeGrip');

    function render(st) {
      currentState = { ...currentState, ...st };
      const isSetup = currentState.displayMode === 'setup';
      box.className = isSetup ? 'mode-setup' : 'mode-transparent';
      label.style.display = isSetup ? 'block' : 'none';
      resizeGrip.style.display = isSetup ? 'block' : 'none';
      ghostBadge.style.display = isSetup ? 'none' : 'block';
      const txt = (currentState.index + 1) + ' • ' + (TARGET_NAMES[currentState.target] || 'Таймер');
      label.textContent = txt;
      ghostBadge.textContent = String(currentState.index + 1);
    }

    function flashStamp() {
      box.classList.add('stamped');
      setTimeout(() => box.classList.remove('stamped'), 210);
    }

    // Свободное перетаскивание области кальки по всему рабочему столу (включая другие мониторы)
    box.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || currentState.displayMode !== 'setup') return;
      if (e.target === resizeGrip) return;
      e.preventDefault();
      try { box.setPointerCapture(e.pointerId); } catch {}
      if (window.electronAPI && window.electronAPI.overlayDragStart) {
        window.electronAPI.overlayDragStart({ kind: 'kalka-zone', zoneId: currentState.id });
      }

      function onMove() {
        if (window.electronAPI && window.electronAPI.overlayDragMove) {
          window.electronAPI.overlayDragMove({ kind: 'kalka-zone', zoneId: currentState.id });
        }
      }

      function onUp(ev) {
        try { box.releasePointerCapture(ev.pointerId); } catch {}
        box.removeEventListener('pointermove', onMove);
        box.removeEventListener('pointerup', onUp);
        box.removeEventListener('pointercancel', onUp);
        if (window.electronAPI && window.electronAPI.overlayDragEnd) {
          window.electronAPI.overlayDragEnd({ kind: 'kalka-zone', zoneId: currentState.id });
        }
      }

      box.addEventListener('pointermove', onMove);
      box.addEventListener('pointerup', onUp);
      box.addEventListener('pointercancel', onUp);
    });

    resizeGrip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || currentState.displayMode !== 'setup') return;
      e.preventDefault();
      e.stopPropagation();
      try { resizeGrip.setPointerCapture(e.pointerId); } catch {}
      const startX = e.screenX;
      const startY = e.screenY;
      const startW = window.innerWidth;
      const startH = window.innerHeight;

      function onMove(ev) {
        const nextW = Math.max(44, Math.min(520, startW + (ev.screenX - startX)));
        const nextH = Math.max(28, Math.min(360, startH + (ev.screenY - startY)));
        if (window.electronAPI && window.electronAPI.kalkaOverlaySendAction) {
          window.electronAPI.kalkaOverlaySendAction({
            type: 'resize-zone',
            action: 'resize-zone',
            id: currentState.id,
            zoneId: currentState.id,
            width: nextW,
            height: nextH,
          });
        }
      }

      function onUp(ev) {
        try { resizeGrip.releasePointerCapture(ev.pointerId); } catch {}
        resizeGrip.removeEventListener('pointermove', onMove);
        resizeGrip.removeEventListener('pointerup', onUp);
        resizeGrip.removeEventListener('pointercancel', onUp);
      }

      resizeGrip.addEventListener('pointermove', onMove);
      resizeGrip.addEventListener('pointerup', onUp);
      resizeGrip.addEventListener('pointercancel', onUp);
    });

    if (window.electronAPI && window.electronAPI.onOverlayStatePush) {
      window.electronAPI.onOverlayStatePush((data) => {
        if (!data) return;
        if (data.kind === 'kalka-zone') {
          render(data);
        } else if (data.kind === 'kalka-stamp') {
          flashStamp();
        }
      });
    }
    if (window.electronAPI && window.electronAPI.overlayRequestState) {
      window.electronAPI.overlayRequestState({ kind: 'kalka-zone', zoneId: currentState.id });
    }
  </script>
</body>
</html>`;
}

function buildKalkaControlHtml() {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; user-select: none; font-family: 'Segoe UI', system-ui, sans-serif; }
  html, body { width: 100%; height: auto; overflow: hidden; background: transparent; }
  .frame-pad {
    padding: 8px;
    width: 100%;
  }
  .card {
    width: 100%;
    background: #FFFFFF;
    border-radius: 22px;
    border: 1px solid #D9DCE2;
    box-shadow: 0 10px 26px rgba(15, 23, 42, 0.18);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .header {
    padding: 11px 15px;
    border-bottom: 1px solid #EBECEF;
    display: flex;
    align-items: center;
    justify-content: space-between;
    cursor: grab;
  }
  .header:active { cursor: grabbing; }
  .header h3 { font-size: 15px; font-weight: 800; color: #1D2023; pointer-events: none; }
  .close-btn {
    width: 28px; height: 28px; border-radius: 999px; border: none;
    background: #F2F3F7; color: #1D2023; font-size: 15px; font-weight: 700;
    cursor: pointer;
    display: flex; align-items: center; justify-content: center;
  }
  .close-btn:hover { background: #E5E7EB; }
  .body { padding: 14px; display: flex; flex-direction: column; gap: 12px; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .lbl { font-size: 12px; font-weight: 600; color: #626C77; }
  .seg { display: inline-flex; background: #F2F3F7; padding: 2px; border-radius: 11px; border: 1px solid #E4E7EC; }
  .seg button {
    height: 27px; padding: 0 10px; border-radius: 8px; border: none;
    font-size: 11.5px; font-weight: 700; cursor: pointer; background: transparent; color: #626C77;
  }
  .seg button.active { background: #1D2023; color: #FFFFFF; }
  .stepper { display: flex; align-items: center; gap: 6px; }
  .step-btn {
    width: 30px; height: 30px; border-radius: 10px; border: none; padding: 0;
    background: #F2F3F7; color: #1D2023; cursor: pointer;
    display: inline-flex; align-items: center; justify-content: center; line-height: 1;
  }
  .step-btn:hover { background: #E5E7EB; }
  .count-inp {
    width: 46px; height: 30px; border-radius: 10px; border: 1px solid #D5D8DD; padding: 0;
    text-align: center; font-size: 13px; font-weight: 700; color: #1D2023; outline: none;
    line-height: 28px; font-variant-numeric: tabular-nums;
    appearance: textfield; -moz-appearance: textfield;
  }
  .count-inp::-webkit-outer-spin-button,
  .count-inp::-webkit-inner-spin-button {
    -webkit-appearance: none;
    margin: 0;
  }
  .count-inp:focus { border-color: #0077FF; }
  .zones-list { display: flex; flex-direction: column; gap: 7px; max-height: 250px; overflow-y: auto; }
  .zone-item {
    display: flex; align-items: center; justify-content: space-between; gap: 7px;
    background: #F8F9FB; padding: 6px 8px; border-radius: 14px; border: 1px solid #EBECEF;
  }
  .zone-name { font-size: 12px; font-weight: 700; color: #1D2023; width: 56px; flex-shrink: 0; white-space: nowrap; }
  .target-group { display: flex; flex: 1; min-width: 0; gap: 5px; }
  .t-btn {
    flex: 1 1 auto; min-width: max-content; height: 28px; padding: 0 9px; border-radius: 8px; border: 1px solid #D5D8DD;
    background: #FFFFFF; color: #1D2023; font-size: 11px; font-weight: 600; cursor: pointer;
    display: inline-flex; align-items: center; justify-content: center; text-align: center;
    white-space: nowrap; line-height: 1;
  }
  .t-btn.active { border-color: #0077FF; background: #F0F7FF; font-weight: 700; color: #0077FF; }
  .del-btn {
    width: 26px; height: 26px; border-radius: 8px; border: none; padding: 0;
    background: transparent; color: #94A3B8; font-size: 15px; cursor: pointer; flex-shrink: 0;
    display: inline-flex; align-items: center; justify-content: center; line-height: 1;
  }
  .del-btn:hover { background: #FEF2F2; color: #FF0032; }
  .add-link {
    border: none; background: transparent; color: #0077FF;
    font-size: 12px; font-weight: 700; cursor: pointer; text-align: left; width: fit-content;
  }
  .add-link:hover { color: #0055CC; }
</style>
</head>
<body>
  <div id="framePad" class="frame-pad">
    <div class="card">
      <div id="dragHeader" class="header" title="Перетаскивайте окно Кальки свободно в любое место экрана">
        <h3>Калька</h3>
        <button id="closeBtn" class="close-btn" type="button">×</button>
      </div>
      <div class="body">
        <div class="row">
          <span class="lbl">Режим</span>
          <div class="seg" id="modeSeg">
            <button type="button" data-mode="setup">Настройка</button>
            <button type="button" data-mode="transparent">Прозрачный</button>
            <button type="button" data-mode="off">Выкл</button>
          </div>
        </div>
        <div class="row">
          <span class="lbl">Количество</span>
          <div class="stepper">
            <button id="minusBtn" class="step-btn" type="button" aria-label="Уменьшить"><svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2.25 6H9.75" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>
            <input id="countInp" class="count-inp" type="number" min="0" max="12" value="1" />
            <button id="plusBtn" class="step-btn" type="button" aria-label="Увеличить"><svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M6 2.25V9.75M2.25 6H9.75" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>
          </div>
        </div>
        <div id="zonesList" class="zones-list"></div>
        <button id="addBtn" class="add-link" type="button">+ Добавить кальку</button>
      </div>
    </div>
  </div>
  <script>
    let state = { zones: [], displayMode: 'setup' };
    const framePad = document.getElementById('framePad');
    const dragHeader = document.getElementById('dragHeader');
    const closeBtn = document.getElementById('closeBtn');
    const modeSeg = document.getElementById('modeSeg');
    const countInp = document.getElementById('countInp');
    const zonesList = document.getElementById('zonesList');

    function send(payload) {
      if (window.electronAPI && window.electronAPI.kalkaOverlaySendAction) {
        window.electronAPI.kalkaOverlaySendAction(payload);
      }
    }

    function syncControlHeight() {
      requestAnimationFrame(() => {
        const rect = framePad.getBoundingClientRect();
        const h = Math.max(190, Math.min(540, Math.ceil(rect.height) + 2));
        send({ type: 'resize-control', height: h });
      });
    }

    function render(next) {
      state = { ...state, ...next };
      countInp.value = state.zones.length;
      Array.from(modeSeg.querySelectorAll('button')).forEach((b) => {
        b.className = b.dataset.mode === state.displayMode ? 'active' : '';
      });
      zonesList.innerHTML = '';
      state.zones.forEach((z, idx) => {
        const row = document.createElement('div');
        row.className = 'zone-item';
        const opts = [
          { k: 'calls', l: 'Звонки' },
          { k: 'saved', l: 'Сохранение' },
          { k: 'timer', l: 'Таймер' },
        ];
        row.innerHTML =
          '<span class="zone-name">Калька ' + (idx + 1) + '</span>' +
          '<div class="target-group">' +
          opts.map((o) =>
            '<button type="button" class="t-btn ' + (z.target === o.k ? 'active' : '') + '" data-id="' + z.id + '" data-t="' + o.k + '">' + o.l + '</button>'
          ).join('') +
          '</div>' +
          '<button type="button" class="del-btn" data-del="' + z.id + '">×</button>';
        zonesList.appendChild(row);
      });
      syncControlHeight();
    }

    // Свободное перетаскивание окна управления Калькой за пределы программы и между мониторами
    dragHeader.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('button, input')) return;
      e.preventDefault();
      try { dragHeader.setPointerCapture(e.pointerId); } catch {}
      if (window.electronAPI && window.electronAPI.overlayDragStart) {
        window.electronAPI.overlayDragStart({ kind: 'kalka-control' });
      }

      function onMove() {
        if (window.electronAPI && window.electronAPI.overlayDragMove) {
          window.electronAPI.overlayDragMove({ kind: 'kalka-control' });
        }
      }

      function onUp(ev) {
        try { dragHeader.releasePointerCapture(ev.pointerId); } catch {}
        dragHeader.removeEventListener('pointermove', onMove);
        dragHeader.removeEventListener('pointerup', onUp);
        dragHeader.removeEventListener('pointercancel', onUp);
        if (window.electronAPI && window.electronAPI.overlayDragEnd) {
          window.electronAPI.overlayDragEnd({ kind: 'kalka-control' });
        }
      }

      dragHeader.addEventListener('pointermove', onMove);
      dragHeader.addEventListener('pointerup', onUp);
      dragHeader.addEventListener('pointercancel', onUp);
    });

    closeBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    closeBtn.addEventListener('click', () => send({ type: 'close-control' }));
    modeSeg.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-mode]');
      if (btn) send({ type: 'set-mode', displayMode: btn.dataset.mode });
    });
    document.getElementById('minusBtn').addEventListener('click', () => send({ type: 'set-count', count: Math.max(0, state.zones.length - 1) }));
    document.getElementById('plusBtn').addEventListener('click', () => send({ type: 'set-count', count: Math.min(12, state.zones.length + 1) }));
    countInp.addEventListener('change', () => send({ type: 'set-count', count: Number(countInp.value) || 0 }));
    document.getElementById('addBtn').addEventListener('click', () => send({ type: 'set-count', count: Math.min(12, state.zones.length + 1) }));
    zonesList.addEventListener('click', (e) => {
      const tBtn = e.target.closest('button[data-t]');
      if (tBtn) {
        send({ type: 'set-zone-target', zoneId: tBtn.dataset.id, target: tBtn.dataset.t });
        return;
      }
      const delBtn = e.target.closest('button[data-del]');
      if (delBtn) {
        send({ type: 'delete-zone', zoneId: delBtn.dataset.del });
      }
    });

    if (window.electronAPI && window.electronAPI.onOverlayStatePush) {
      window.electronAPI.onOverlayStatePush((data) => {
        if (data && data.kind === 'kalka-control') render(data);
      });
    }
    if (window.electronAPI && window.electronAPI.overlayRequestState) {
      window.electronAPI.overlayRequestState({ kind: 'kalka-control' });
    }
  </script>
</body>
</html>`;
}

function buildReadyTimerHtml() {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; user-select: none; font-family: 'Segoe UI', system-ui, sans-serif; }
  html, body { width: max-content; height: max-content; overflow: visible; background: transparent; }
  #rootWrap {
    display: inline-flex;
    width: max-content;
    height: max-content;
    align-items: center;
    position: relative;
    padding: 8px;
  }
  .timer-card {
    background: #FFFFFF;
    border: 1px solid #D9DCE2;
    border-radius: 16px;
    box-shadow: 0 10px 26px rgba(15, 23, 42, 0.18);
    overflow: hidden;
  }
  .drag-surface {
    cursor: grab;
  }
  .drag-surface:active {
    cursor: grabbing;
  }
  /* Полукруглый полупрозрачный язычок справа от прямоугольника таймера для растягивания и увеличения */
  .pull-tab {
    width: 16px;
    height: 36px;
    border-radius: 0 999px 999px 0;
    background: rgba(255, 255, 255, 0.72);
    border: 1px solid rgba(213, 216, 221, 0.92);
    border-left: none;
    box-shadow: 2px 4px 12px rgba(15, 23, 42, 0.12);
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 2px;
    cursor: ew-resize;
    flex-shrink: 0;
    transition: background 0.15s;
  }
  .pull-tab:hover {
    background: rgba(255, 255, 255, 0.96);
  }
  .pull-bar {
    width: 1.5px;
    height: 13px;
    border-radius: 2px;
    background: rgba(98, 108, 119, 0.6);
  }
  .header {
    padding: 9px 13px;
    border-bottom: 1px solid #EBECEF;
    display: flex;
    align-items: center;
    justify-content: space-between;
    cursor: grab;
  }
  .header:active { cursor: grabbing; }
  .header h3 { font-size: 13.5px; font-weight: 800; color: #1D2023; pointer-events: none; }
  .close-btn {
    width: 26px; height: 26px; border-radius: 999px; border: none;
    background: #F2F3F7; color: #1D2023; font-size: 14px; font-weight: 700;
    cursor: pointer; display: flex; align-items: center; justify-content: center;
  }
  .close-btn:hover { background: #E5E7EB; }
  .time-box {
    background: #F8F9FB;
    border: 1px solid #E4E7EC;
    display: flex;
    align-items: center;
    justify-content: center;
    font-variant-numeric: tabular-nums;
    font-weight: 900;
    color: #1D2023;
    letter-spacing: -0.02em;
  }
  .time-box.running { border-color: #0077FF; }
  .btn-start {
    border: none;
    background: #FF0023;
    color: #FFFFFF;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
  }
  .btn-start:hover { background: #E30613; }
  .btn-pause {
    border: none;
    background: #1D2023;
    color: #FFFFFF;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
  }
  .btn-pause:hover { background: #2F343A; }
  .btn-reset {
    border: none;
    background: #F2F3F7;
    color: #1D2023;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
  }
  .btn-reset:hover { background: #E5E7EB; }
  .setup-body { padding: 12px 13px; display: flex; flex-direction: column; gap: 10px; }
  .section { padding-top: 8px; border-top: 1px solid #EBECEF; display: flex; flex-direction: column; gap: 6px; }
  .row-between { display: flex; align-items: center; justify-content: space-between; }
  .lbl { font-size: 11px; font-weight: 600; color: #8C95A0; }
  .inputs-row { display: flex; align-items: center; gap: 6px; }
  .time-group {
    flex: 1; display: flex; align-items: center; justify-content: center;
    background: #FFFFFF; padding: 0 10px; height: 32px; border-radius: 12px;
    border: 1px solid #D5D8DD; transition: border-color 0.15s;
  }
  .time-group:focus-within { border-color: #0077FF; box-shadow: 0 0 0 1px rgba(0, 119, 255, 0.25); }
  .time-seg {
    display: inline-flex; align-items: baseline; justify-content: center; cursor: text;
  }
  .time-seg input {
    width: 26px; text-align: right; border: none; outline: none; background: transparent;
    font-size: 12px; font-weight: 700; color: #1D2023; font-variant-numeric: tabular-nums;
    -moz-appearance: textfield;
  }
  .time-seg input::-webkit-outer-spin-button,
  .time-seg input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
  .time-seg span { font-size: 11px; font-weight: 500; color: #8C95A0; margin-left: 2px; user-select: none; }
  .time-colon { color: #C8CDD5; font-size: 12px; font-weight: 700; margin: 0 7px; user-select: none; }
  .ok-btn {
    height: 32px; padding: 0 12px; border-radius: 12px; border: none;
    background: #F2F3F7; color: #1D2023; font-size: 12px; font-weight: 700; cursor: pointer; flex-shrink: 0;
  }
  .ok-btn:hover { background: #E5E7EB; }
  .fav-list { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 5px 5px 0 0; max-height: 92px; overflow-y: auto; }
  .fav-chip-wrap { position: relative; display: inline-flex; }
  .fav-pick {
    height: 28px; padding: 0 10px; border-radius: 12px; border: 1px solid #EBECEF;
    background: #F8F9FB; font-size: 12px; font-weight: 700; color: #1D2023;
    font-variant-numeric: tabular-nums; cursor: pointer; transition: all 0.15s;
  }
  .fav-pick:hover { background: #F2F3F7; }
  .fav-pick.active { border-color: #0077FF; background: #F2F7FF; color: #0055CC; }
  .fav-del {
    opacity: 0; position: absolute; top: -6px; right: -6px;
    width: 16px; height: 16px; border-radius: 999px; border: 1px solid #D5D8DD;
    background: #FFFFFF; color: #626C77; font-size: 11px; line-height: 1;
    display: flex; align-items: center; justify-content: center;
    cursor: pointer; transition: all 0.15s; box-shadow: 0 1px 2px rgba(0,0,0,0.08);
  }
  .fav-chip-wrap:hover .fav-del,
  .fav-del:focus { opacity: 1; }
  .fav-del:hover { background: #FF0032; border-color: #FF0032; color: #FFFFFF; }
  .fav-save-chip {
    height: 28px; padding: 0 10px; border-radius: 12px; border: 1px dashed #C8CDD5;
    background: transparent; color: #626C77; font-size: 12px; font-weight: 700;
    display: inline-flex; align-items: center; gap: 4px; cursor: pointer; transition: all 0.15s;
  }
  .fav-save-chip:hover { border-color: #0077FF; background: #F2F7FF; color: #0077FF; }
</style>
</head>
<body>
  <div id="rootWrap">
    <div id="timerCard" class="timer-card"></div>
    <div id="pullTab" class="pull-tab" title="Потяните, чтобы увеличить или уменьшить таймер">
      <span class="pull-bar"></span>
      <span class="pull-bar"></span>
    </div>
  </div>
  <script>
    let state = {
      remainingSeconds: 27000,
      targetSeconds: 27000,
      isRunning: false,
      favorites: [3600, 7200, 14400],
      scale: 1,
    };
    let hVal = '7', mVal = '30', sVal = '0';
    let lastTargetSec = -1;
    let isPullingScale = false;

    const rootWrap = document.getElementById('rootWrap');
    const timerCard = document.getElementById('timerCard');
    const pullTab = document.getElementById('pullTab');

    function fmtHms(total) {
      const safe = Math.max(0, Math.floor(total || 0));
      const h = Math.floor(safe / 3600);
      const m = Math.floor((safe % 3600) / 60);
      const s = safe % 60;
      return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    }

    function send(payload) {
      if (window.electronAPI && window.electronAPI.readyTimerSendAction) {
        window.electronAPI.readyTimerSendAction(payload);
      }
    }

    function syncWindowSize() {
      requestAnimationFrame(() => {
        const rect = rootWrap.getBoundingClientRect();
        const w = Math.ceil(rect.width) + 2;
        const h = Math.ceil(rect.height) + 2;
        if (w > 40 && h > 20) {
          send({ type: 'resize-window', width: w, height: h });
        }
      });
    }

    // Свободное перетаскивание окна Таймера Ready за пределы программы и на любой монитор
    timerCard.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('button, input, label, select, textarea')) return;
      e.preventDefault();
      try { timerCard.setPointerCapture(e.pointerId); } catch {}
      if (window.electronAPI && window.electronAPI.overlayDragStart) {
        window.electronAPI.overlayDragStart({ kind: 'ready-timer' });
      }

      function onMove() {
        if (window.electronAPI && window.electronAPI.overlayDragMove) {
          window.electronAPI.overlayDragMove({ kind: 'ready-timer' });
        }
      }

      function onUp(ev) {
        try { timerCard.releasePointerCapture(ev.pointerId); } catch {}
        timerCard.removeEventListener('pointermove', onMove);
        timerCard.removeEventListener('pointerup', onUp);
        timerCard.removeEventListener('pointercancel', onUp);
        if (window.electronAPI && window.electronAPI.overlayDragEnd) {
          window.electronAPI.overlayDragEnd({ kind: 'ready-timer' });
        }
      }

      timerCard.addEventListener('pointermove', onMove);
      timerCard.addEventListener('pointerup', onUp);
      timerCard.addEventListener('pointercancel', onUp);
    });

    let renderedCompactState = null;
    let renderedScale = null;
    let renderedFavSig = '';

    function render(next) {
      state = { ...state, ...next };
      const s = Math.max(0.85, Math.min(2.25, Number(state.scale) || 1));
      if (state.targetSeconds !== lastTargetSec) {
        lastTargetSec = state.targetSeconds;
        hVal = String(Math.floor(state.targetSeconds / 3600));
        mVal = String(Math.floor((state.targetSeconds % 3600) / 60));
        sVal = String(state.targetSeconds % 60);
      }

      const isPausedMidway = !state.isRunning && state.remainingSeconds > 0 && state.remainingSeconds < state.targetSeconds;
      const isCompact = state.isRunning || isPausedMidway;

      const boxH = Math.round(36 * s);
      const fontTime = Math.round(18 * s);
      const fontBtn = Math.round(12 * s);
      const padXTime = Math.round(12 * s);
      const padXBtn = Math.round(14 * s);
      const padCardX = Math.round(13 * s);
      const padCardY = Math.round(10 * s);
      const gapPx = Math.round(9 * s);
      const radPx = Math.round(12 * s);

      pullTab.style.height = Math.max(32, Math.round(36 * s)) + 'px';
      pullTab.style.width = Math.max(15, Math.round(16 * Math.min(1.35, s))) + 'px';

      if (isCompact) {
        const existingBox = document.getElementById('compactTimeBox');
        const existingToggle = document.getElementById('toggleBtn');
        if (renderedCompactState === true && renderedScale === s && existingBox && existingToggle) {
          existingBox.textContent = fmtHms(state.remainingSeconds);
          existingBox.className = 'time-box ' + (state.isRunning ? 'running' : '');
          existingToggle.textContent = state.isRunning ? 'Пауза' : 'Старт';
          existingToggle.className = state.isRunning ? 'btn-pause' : 'btn-start';
          return;
        }
        renderedCompactState = true;
        renderedScale = s;
        renderedFavSig = '';

        timerCard.className = 'timer-card drag-surface';
        timerCard.style.width = 'auto';
        timerCard.style.padding = padCardY + 'px ' + padCardX + 'px';
        timerCard.style.borderRadius = Math.round(16 * Math.min(1.4, s)) + 'px';
        timerCard.innerHTML =
          '<div style="display:flex;align-items:center;gap:' + gapPx + 'px;">' +
            '<div id="compactTimeBox" class="time-box ' + (state.isRunning ? 'running' : '') + '" style="height:' + boxH + 'px;padding:0 ' + padXTime + 'px;border-radius:' + radPx + 'px;font-size:' + fontTime + 'px;">' +
              fmtHms(state.remainingSeconds) +
            '</div>' +
            '<button id="toggleBtn" type="button" class="' + (state.isRunning ? 'btn-pause' : 'btn-start') + '" style="height:' + boxH + 'px;padding:0 ' + padXBtn + 'px;border-radius:' + radPx + 'px;font-size:' + fontBtn + 'px;">' +
              (state.isRunning ? 'Пауза' : 'Старт') +
            '</button>' +
            '<button id="resetBtn" type="button" class="btn-reset" style="height:' + boxH + 'px;padding:0 ' + Math.round(12 * s) + 'px;border-radius:' + radPx + 'px;font-size:' + fontBtn + 'px;">' +
              'Сброс' +
            '</button>' +
          '</div>';

        document.getElementById('toggleBtn').addEventListener('click', () => send({ type: 'toggle-run' }));
        document.getElementById('resetBtn').addEventListener('click', () => send({ type: 'reset' }));
      } else {
        const favSig = JSON.stringify(state.favorites || []) + ':' + state.targetSeconds;
        const existingSetupBox = document.getElementById('setupTimeBox');
        if (renderedCompactState === false && renderedScale === s && renderedFavSig === favSig && existingSetupBox) {
          existingSetupBox.textContent = fmtHms(state.remainingSeconds);
          return;
        }
        renderedCompactState = false;
        renderedScale = s;
        renderedFavSig = favSig;

        timerCard.className = 'timer-card';
        timerCard.style.padding = '0';
        timerCard.style.width = Math.max(300, Math.round(300 * s)) + 'px';
        timerCard.style.borderRadius = Math.round(16 * Math.min(1.4, s)) + 'px';

        const favItems = (state.favorites || []).map((f) =>
          '<div class="fav-chip-wrap">' +
            '<button type="button" class="fav-pick ' + (f === state.targetSeconds ? 'active' : '') + '" data-fav="' + f + '">' + fmtHms(f) + '</button>' +
            '<button type="button" class="fav-del" data-delfav="' + f + '" title="Удалить">×</button>' +
          '</div>'
        ).join('');

        const favHtml =
          '<div class="section">' +
            '<span class="lbl">Избранное</span>' +
            '<div class="fav-list">' +
              favItems +
              '<button id="addFavBtn" type="button" class="fav-save-chip" title="Сохранить текущее время в избранное">+ Сохранить</button>' +
            '</div>' +
          '</div>';

        timerCard.innerHTML =
          '<div class="header drag-surface" title="Перетаскивайте таймер свободно в любое место экрана">' +
            '<h3>Таймер Ready</h3>' +
            '<button id="closeBtn" class="close-btn" type="button">×</button>' +
          '</div>' +
          '<div class="setup-body">' +
            '<div style="display:flex;align-items:center;gap:' + gapPx + 'px;">' +
              '<div id="setupTimeBox" class="time-box drag-surface" style="flex:1;height:' + boxH + 'px;padding:0 ' + padXTime + 'px;border-radius:' + radPx + 'px;font-size:' + fontTime + 'px;">' +
                fmtHms(state.remainingSeconds) +
              '</div>' +
              '<button id="startBtn" type="button" class="btn-start" style="height:' + boxH + 'px;padding:0 ' + padXBtn + 'px;border-radius:' + radPx + 'px;font-size:' + fontBtn + 'px;">Старт</button>' +
              '<button id="resetBtn" type="button" class="btn-reset" style="height:' + boxH + 'px;padding:0 ' + Math.round(12 * s) + 'px;border-radius:' + radPx + 'px;font-size:' + fontBtn + 'px;">Сброс</button>' +
            '</div>' +
            '<div class="section">' +
              '<div class="inputs-row">' +
                '<div class="time-group">' +
                  '<label class="time-seg"><input id="hInp" type="number" inputmode="numeric" min="0" max="99" value="' + hVal + '" /><span>ч</span></label>' +
                  '<span class="time-colon">:</span>' +
                  '<label class="time-seg"><input id="mInp" type="number" inputmode="numeric" min="0" max="9999" value="' + mVal + '" /><span>м</span></label>' +
                  '<span class="time-colon">:</span>' +
                  '<label class="time-seg"><input id="sInp" type="number" inputmode="numeric" min="0" max="99999" value="' + sVal + '" /><span>с</span></label>' +
                '</div>' +
                '<button id="okBtn" type="button" class="ok-btn">ОК</button>' +
              '</div>' +
            '</div>' +
            favHtml +
          '</div>';

        const hInp = document.getElementById('hInp');
        const mInp = document.getElementById('mInp');
        const sInp = document.getElementById('sInp');
        hInp.addEventListener('input', (e) => { hVal = e.target.value; });
        mInp.addEventListener('input', (e) => { mVal = e.target.value; });
        sInp.addEventListener('input', (e) => { sVal = e.target.value; });
        const onEnterApply = (e) => {
          if (e.key === 'Enter') {
            const total = computeSec();
            if (total > 0) send({ type: 'apply-duration', totalSeconds: total });
          }
        };
        hInp.addEventListener('keydown', onEnterApply);
        mInp.addEventListener('keydown', onEnterApply);
        sInp.addEventListener('keydown', onEnterApply);

        function computeSec() {
          const h = Math.max(0, Math.floor(Number(hVal) || 0));
          const m = Math.max(0, Math.floor(Number(mVal) || 0));
          const sec = Math.max(0, Math.floor(Number(sVal) || 0));
          return h * 3600 + m * 60 + sec;
        }

        document.getElementById('closeBtn').addEventListener('click', () => send({ type: 'close' }));
        document.getElementById('startBtn').addEventListener('click', () => {
          const total = computeSec();
          if (total > 0 && total !== state.targetSeconds) {
            send({ type: 'apply-duration', totalSeconds: total });
          }
          send({ type: 'toggle-run' });
        });
        document.getElementById('resetBtn').addEventListener('click', () => send({ type: 'reset' }));
        document.getElementById('okBtn').addEventListener('click', () => {
          const total = computeSec();
          if (total > 0) send({ type: 'apply-duration', totalSeconds: total });
        });
        document.getElementById('addFavBtn').addEventListener('click', () => {
          const total = computeSec() || state.targetSeconds;
          if (total > 0) {
            send({ type: 'apply-duration', totalSeconds: total });
            send({ type: 'add-favorite', totalSeconds: total });
          }
        });
        timerCard.querySelectorAll('button[data-fav]').forEach((b) => {
          b.addEventListener('click', () => send({ type: 'apply-duration', totalSeconds: Number(b.dataset.fav) }));
        });
        timerCard.querySelectorAll('button[data-delfav]').forEach((b) => {
          b.addEventListener('click', () => send({ type: 'remove-favorite', totalSeconds: Number(b.dataset.delfav) }));
        });
      }

      syncWindowSize();
    }

    // Растягивание таймера за полукруглый полупрозрачный язычок справа (с pointer capture)
    pullTab.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      try { pullTab.setPointerCapture(e.pointerId); } catch {}
      isPullingScale = true;
      const startScreenX = e.screenX;
      const startScale = Number(state.scale) || 1;

      function onMove(ev) {
        if (!isPullingScale) return;
        const dx = ev.screenX - startScreenX;
        const nextScale = Math.max(0.85, Math.min(2.25, Number((startScale + dx / 170).toFixed(2))));
        if (nextScale !== state.scale) {
          render({ scale: nextScale });
          send({ type: 'set-scale', scale: nextScale });
        }
      }

      function onUp(ev) {
        isPullingScale = false;
        try { pullTab.releasePointerCapture(ev.pointerId); } catch {}
        pullTab.removeEventListener('pointermove', onMove);
        pullTab.removeEventListener('pointerup', onUp);
        pullTab.removeEventListener('pointercancel', onUp);
      }

      pullTab.addEventListener('pointermove', onMove);
      pullTab.addEventListener('pointerup', onUp);
      pullTab.addEventListener('pointercancel', onUp);
    });

    pullTab.addEventListener('dblclick', () => {
      render({ scale: 1 });
      send({ type: 'set-scale', scale: 1 });
    });

    if (window.electronAPI && window.electronAPI.onOverlayStatePush) {
      window.electronAPI.onOverlayStatePush((data) => {
        if (data && data.kind === 'ready-timer' && !isPullingScale) {
          render(data);
        }
      });
    }
    if (window.electronAPI && window.electronAPI.overlayRequestState) {
      window.electronAPI.overlayRequestState({ kind: 'ready-timer' });
    }
  </script>
</body>
</html>`;
}

// IPC нативного перетаскивания любого выносного окна по всему рабочему столу и между мониторами Windows
ipcMain.on('overlay-drag-start', (_event, payload) => {
  const { kind, zoneId } = payload || {};
  const win = resolveOverlayWindowByTarget(kind, zoneId);
  if (!win || win.isDestroyed()) return;
  try {
    activeOverlayDrag = {
      win,
      kind,
      zoneId: zoneId || null,
      startCursor: screen.getCursorScreenPoint(),
      startBounds: win.getBounds(),
    };
    if (kind === 'kalka-zone' && zoneId) {
      const entry = kalkaOverlayWindows.get(zoneId);
      if (entry) entry.suppressBoundsEvent = true;
    }
  } catch {
    activeOverlayDrag = null;
  }
});

ipcMain.on('overlay-drag-move', (_event, payload) => {
  if (!activeOverlayDrag || !activeOverlayDrag.win || activeOverlayDrag.win.isDestroyed()) return;
  const { kind, zoneId } = payload || {};
  if (activeOverlayDrag.kind !== kind) return;
  if (kind === 'kalka-zone' && activeOverlayDrag.zoneId !== (zoneId || null)) return;
  try {
    const cur = screen.getCursorScreenPoint();
    const dx = cur.x - activeOverlayDrag.startCursor.x;
    const dy = cur.y - activeOverlayDrag.startCursor.y;
    const nextX = Math.round(activeOverlayDrag.startBounds.x + dx);
    const nextY = Math.round(activeOverlayDrag.startBounds.y + dy);
    activeOverlayDrag.win.setBounds({
      x: nextX,
      y: nextY,
      width: activeOverlayDrag.startBounds.width,
      height: activeOverlayDrag.startBounds.height,
    });
  } catch {
    // ignore
  }
});

ipcMain.on('overlay-drag-end', (_event, payload) => {
  const drag = activeOverlayDrag;
  activeOverlayDrag = null;
  if (!drag || !drag.win || drag.win.isDestroyed()) return;
  try {
    const b = drag.win.getBounds();
    if (drag.kind === 'ready-timer') {
      lastReadyTimerPos = { x: b.x, y: b.y };
    } else if (drag.kind === 'competitors') {
      lastCompetitorsPos = { x: b.x, y: b.y };
    } else if (drag.kind === 'kalka-control') {
      lastKalkaControlPos = { x: b.x, y: b.y };
    } else if (drag.kind === 'kalka-zone' && drag.zoneId) {
      const entry = kalkaOverlayWindows.get(drag.zoneId);
      if (entry) entry.suppressBoundsEvent = false;
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('kalka-state-changed-from-overlay', {
          type: 'zone-bounds',
          action: 'zone-bounds',
          id: drag.zoneId,
          zoneId: drag.zoneId,
          x: b.x,
          y: b.y,
          width: b.width,
          height: b.height,
        });
      }
    }
  } catch {
    // ignore
  }
});

// Немедленная выдача актуального состояния сразу после загрузки скрипта выносного окна
ipcMain.on('overlay-request-state', (event, payload) => {
  const { kind, zoneId } = payload || {};
  try {
    if (kind === 'ready-timer' && latestReadyTimerPayload) {
      readyTimerLoaded = true;
      event.sender.send('overlay-state-push', {
        kind: 'ready-timer',
        ...latestReadyTimerPayload,
      });
    } else if (kind === 'kalka-control') {
      kalkaControlLoaded = true;
      event.sender.send('overlay-state-push', {
        kind: 'kalka-control',
        ...latestKalkaPayload,
      });
    } else if (kind === 'kalka-zone' && zoneId) {
      const entry = kalkaOverlayWindows.get(zoneId);
      if (entry) entry.loaded = true;
      const zones = latestKalkaPayload.zones || [];
      const idx = zones.findIndex((z) => z.id === zoneId);
      const zone = idx >= 0 ? zones[idx] : entry;
      if (zone) {
        event.sender.send('overlay-state-push', {
          kind: 'kalka-zone',
          id: zoneId,
          index: idx >= 0 ? idx : (entry ? entry.index : 0),
          target: zone.target || 'timer',
          displayMode: latestKalkaPayload.displayMode || 'setup',
        });
      }
    }
  } catch {
    // ignore
  }
});

// Синхронизация выносных окон «Калька» (окно настроек + прозрачные квадраты поверх всех программ Windows)
ipcMain.handle('kalka-sync-windows', async (_event, payload) => {
  try {
    const { isOpen = false, zones = [], displayMode = 'setup' } = payload || {};
    latestKalkaPayload = { isOpen, zones, displayMode };
    const overlayPreload = getOverlayPreloadPath();

    // 1. Выносное окно управления «Калька»
    if (isOpen) {
      if (!kalkaControlWin || kalkaControlWin.isDestroyed()) {
        kalkaControlLoaded = false;
        let ctrlX = 140;
        let ctrlY = 96;
        if (lastKalkaControlPos) {
          const safePos = clampPositionToDisplays(lastKalkaControlPos.x, lastKalkaControlPos.y, 408, 360);
          ctrlX = safePos.x;
          ctrlY = safePos.y;
        } else {
          try {
            const refBounds = mainWindow && !mainWindow.isDestroyed() ? mainWindow.getBounds() : null;
            const wa = refBounds
              ? screen.getDisplayMatching(refBounds).workArea
              : screen.getPrimaryDisplay().workArea;
            ctrlX = refBounds
              ? Math.min(wa.x + wa.width - 418, Math.max(wa.x + 12, refBounds.x + refBounds.width - 424))
              : wa.x + wa.width - 424;
            ctrlY = refBounds
              ? Math.max(wa.y + 12, refBounds.y + 76)
              : wa.y + 76;
          } catch {
            // ignore
          }
        }

        kalkaControlWin = new BrowserWindow({
          x: Math.round(ctrlX),
          y: Math.round(ctrlY),
          width: 408,
          height: 360,
          frame: false,
          thickFrame: false,
          transparent: true,
          backgroundColor: '#00000000',
          autoHideMenuBar: true,
          alwaysOnTop: true,
          skipTaskbar: true,
          resizable: true,
          maximizable: false,
          minimizable: false,
          fullscreenable: false,
          movable: true,
          hasShadow: false,
          show: false,
          webPreferences: {
            preload: overlayPreload,
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: false,
          },
        });
        configureFramelessOverlayWindow(kalkaControlWin);
        loadOverlayWindowContent(kalkaControlWin, 'kalka-control.html', buildKalkaControlHtml());
        kalkaControlWin.webContents.on('did-finish-load', () => {
          kalkaControlLoaded = true;
          if (kalkaControlWin && !kalkaControlWin.isDestroyed()) {
            kalkaControlWin.webContents.send('overlay-state-push', {
              kind: 'kalka-control',
              ...latestKalkaPayload,
            });
            kalkaControlWin.show();
            try { kalkaControlWin.moveTop(); } catch {}
          }
        });
        setTimeout(() => {
          if (kalkaControlWin && !kalkaControlWin.isDestroyed() && !kalkaControlWin.isVisible()) {
            kalkaControlWin.show();
          }
        }, 450);
        kalkaControlWin.on('blur', () => {
          if (activeOverlayDrag && activeOverlayDrag.kind === 'kalka-control') {
            activeOverlayDrag = null;
          }
        });
        kalkaControlWin.on('closed', () => {
          kalkaControlWin = null;
          kalkaControlLoaded = false;
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('kalka-state-changed-from-overlay', {
              type: 'close-control',
              action: 'close-control',
            });
          }
        });
      } else if (kalkaControlLoaded) {
        kalkaControlWin.webContents.send('overlay-state-push', {
          kind: 'kalka-control',
          ...latestKalkaPayload,
        });
        if (!kalkaControlWin.isVisible()) {
          kalkaControlWin.show();
          kalkaControlWin.moveTop();
        }
      }
    } else if (kalkaControlWin && !kalkaControlWin.isDestroyed()) {
      try {
        const b = kalkaControlWin.getBounds();
        lastKalkaControlPos = { x: b.x, y: b.y };
      } catch {
        // ignore
      }
      kalkaControlWin.close();
      kalkaControlWin = null;
      kalkaControlLoaded = false;
    }

    // 2. Выносные прозрачные квадраты «Калька» поверх всех окон Windows
    if (displayMode === 'off' || !Array.isArray(zones) || zones.length === 0) {
      stopWin32MouseHook();
      for (const entry of kalkaOverlayWindows.values()) {
        if (entry.win && !entry.win.isDestroyed()) entry.win.close();
      }
      kalkaOverlayWindows.clear();
      return { ok: true, external: true };
    }

    if (displayMode === 'transparent') {
      ensureWin32MouseHook();
    } else {
      stopWin32MouseHook();
    }

    const activeIds = new Set(zones.map((z) => z.id));
    for (const [id, entry] of kalkaOverlayWindows.entries()) {
      if (!activeIds.has(id)) {
        if (entry.win && !entry.win.isDestroyed()) entry.win.close();
        kalkaOverlayWindows.delete(id);
      }
    }

    const isSetup = displayMode === 'setup';
    const zoneHtmlContent = buildKalkaZoneHtml();

    zones.forEach((zone, idx) => {
      let entry = kalkaOverlayWindows.get(zone.id);
      if (!entry || !entry.win || entry.win.isDestroyed()) {
        const zW = Math.max(44, Math.round(zone.width || 112));
        const zH = Math.max(28, Math.round(zone.height || 56));
        const rawX = typeof zone.x === 'number' ? Math.round(zone.x) : 160 + idx * 28;
        const rawY = typeof zone.y === 'number' ? Math.round(zone.y) : 140 + idx * 28;
        const clamped = clampPositionToDisplays(rawX, rawY, zW, zH);

        const win = new BrowserWindow({
          x: clamped.x,
          y: clamped.y,
          width: zW,
          height: zH,
          frame: false,
          thickFrame: false,
          transparent: true,
          backgroundColor: '#00000000',
          autoHideMenuBar: true,
          alwaysOnTop: true,
          skipTaskbar: true,
          resizable: true,
          maximizable: false,
          minimizable: false,
          fullscreenable: false,
          movable: true,
          focusable: isSetup,
          hasShadow: false,
          show: false,
          webPreferences: {
            preload: overlayPreload,
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: false,
          },
        });
        configureFramelessOverlayWindow(win);
        // В режиме «Прозрачный» окно 100% пропускает клики сквозь себя на кнопку под ним!
        try { win.setIgnoreMouseEvents(!isSetup, { forward: true }); } catch {}

        entry = {
          win,
          loaded: false,
          suppressBoundsEvent: false,
          target: zone.target,
          index: idx,
          lastDisplayMode: displayMode,
        };
        kalkaOverlayWindows.set(zone.id, entry);

        loadOverlayWindowContent(win, 'kalka-zone.html', zoneHtmlContent, { zoneId: zone.id });
        win.webContents.on('did-finish-load', () => {
          entry.loaded = true;
          if (!win.isDestroyed()) {
            win.webContents.send('overlay-state-push', {
              kind: 'kalka-zone',
              id: zone.id,
              index: idx,
              target: zone.target,
              displayMode,
            });
            try { win.showInactive(); } catch { win.show(); }
            try { win.moveTop(); } catch {}
          }
        });
        setTimeout(() => {
          if (!win.isDestroyed() && !win.isVisible()) {
            try { win.showInactive(); } catch { win.show(); }
          }
        }, 450);

        win.on('closed', () => {
          kalkaOverlayWindows.delete(zone.id);
        });
      } else {
        const { win } = entry;
        entry.target = zone.target;
        entry.index = idx;
        // Меняем нативные свойства окна ТОЛЬКО при реальной смене режима (чтобы не прерывать перетаскивание!)
        if (entry.lastDisplayMode !== displayMode) {
          entry.lastDisplayMode = displayMode;
          win.setFocusable(isSetup);
          win.setIgnoreMouseEvents(!isSetup, { forward: true });
          win.setAlwaysOnTop(true, 'screen-saver');
        }
        if (entry.loaded) {
          win.webContents.send('overlay-state-push', {
            kind: 'kalka-zone',
            id: zone.id,
            index: idx,
            target: zone.target,
            displayMode,
          });
        }
      }
    });

    return { ok: true, external: true };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
});

// Обработка сигналов от выносных окон «Калька»
ipcMain.on('kalka-overlay-action', (_event, payload) => {
  const act = payload && (payload.type || payload.action);
  if (!act) return;
  const zId = payload.zoneId || payload.id;

  if (act === 'trigger') {
    triggerKalkaZoneSignal(zId, payload.target);
    return;
  }

  if (act === 'resize-control') {
    if (kalkaControlWin && !kalkaControlWin.isDestroyed() && (!activeOverlayDrag || activeOverlayDrag.kind !== 'kalka-control')) {
      const nextH = Math.max(190, Math.min(540, Math.round(Number(payload.height) || 360)));
      try {
        const b = kalkaControlWin.getBounds();
        if (Math.abs(b.height - nextH) > 2) {
          kalkaControlWin.setBounds({ x: b.x, y: b.y, width: b.width, height: nextH });
        }
      } catch {
        // ignore
      }
    }
    return;
  }

  if (act === 'resize-zone' && zId) {
    const entry = kalkaOverlayWindows.get(zId);
    if (entry && entry.win && !entry.win.isDestroyed()) {
      const b = entry.win.getBounds();
      const nextW = Math.max(44, Math.min(520, Math.round(Number(payload.width) || b.width)));
      const nextH = Math.max(28, Math.min(360, Math.round(Number(payload.height) || b.height)));
      try {
        entry.win.setBounds({ x: b.x, y: b.y, width: nextW, height: nextH });
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('kalka-state-changed-from-overlay', {
            type: 'zone-bounds',
            action: 'zone-bounds',
            id: zId,
            zoneId: zId,
            x: b.x,
            y: b.y,
            width: nextW,
            height: nextH,
          });
        }
      } catch {
        // ignore
      }
    }
    return;
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('kalka-state-changed-from-overlay', {
      ...payload,
      type: act,
      action: act,
      id: zId,
      zoneId: zId,
    });
  }
});

// Синхронизация выносного окна «Таймер Ready» за пределами главного окна
ipcMain.handle('ready-timer-sync-window', async (_event, payload) => {
  try {
    const { isOpen = false } = payload || {};
    latestReadyTimerPayload = payload;
    const overlayPreload = getOverlayPreloadPath();

    if (!isOpen) {
      if (readyTimerWin && !readyTimerWin.isDestroyed()) {
        try {
          const b = readyTimerWin.getBounds();
          lastReadyTimerPos = { x: b.x, y: b.y };
        } catch {
          // ignore
        }
        readyTimerWin.close();
      }
      readyTimerWin = null;
      readyTimerLoaded = false;
      return { ok: true, external: true };
    }

    if (!readyTimerWin || readyTimerWin.isDestroyed()) {
      readyTimerLoaded = false;
      let startX = 180;
      let startY = 120;
      if (lastReadyTimerPos) {
        const safePos = clampPositionToDisplays(lastReadyTimerPos.x, lastReadyTimerPos.y, 350, 260);
        startX = safePos.x;
        startY = safePos.y;
      } else {
        try {
          const refBounds = mainWindow && !mainWindow.isDestroyed() ? mainWindow.getBounds() : null;
          const wa = refBounds
            ? screen.getDisplayMatching(refBounds).workArea
            : screen.getPrimaryDisplay().workArea;
          startX = refBounds
            ? Math.min(wa.x + wa.width - 360, Math.max(wa.x + 12, refBounds.x + refBounds.width - 370))
            : wa.x + wa.width - 370;
          startY = refBounds
            ? Math.max(wa.y + 12, refBounds.y + 84)
            : wa.y + 84;
        } catch {
          // ignore
        }
      }

      readyTimerWin = new BrowserWindow({
        x: Math.round(startX),
        y: Math.round(startY),
        width: 348,
        height: 270,
        frame: false,
        thickFrame: false,
        transparent: true,
        backgroundColor: '#00000000',
        autoHideMenuBar: true,
        alwaysOnTop: true,
        skipTaskbar: true,
        resizable: true,
        maximizable: false,
        minimizable: false,
        fullscreenable: false,
        movable: true,
        hasShadow: false,
        show: false,
        webPreferences: {
          preload: overlayPreload,
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: false,
        },
      });
      configureFramelessOverlayWindow(readyTimerWin);
      loadOverlayWindowContent(readyTimerWin, 'ready-timer.html', buildReadyTimerHtml());
      readyTimerWin.webContents.on('did-finish-load', () => {
        readyTimerLoaded = true;
        if (readyTimerWin && !readyTimerWin.isDestroyed() && latestReadyTimerPayload) {
          readyTimerWin.webContents.send('overlay-state-push', {
            kind: 'ready-timer',
            ...latestReadyTimerPayload,
          });
          readyTimerWin.show();
          try { readyTimerWin.moveTop(); } catch {}
        }
      });
      setTimeout(() => {
        if (readyTimerWin && !readyTimerWin.isDestroyed() && !readyTimerWin.isVisible()) {
          readyTimerWin.show();
        }
      }, 450);
      readyTimerWin.on('blur', () => {
        if (activeOverlayDrag && activeOverlayDrag.kind === 'ready-timer') {
          activeOverlayDrag = null;
        }
      });
      readyTimerWin.on('closed', () => {
        readyTimerWin = null;
        readyTimerLoaded = false;
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('ready-timer-action-from-overlay', {
            type: 'close',
            action: 'close',
          });
        }
      });
    } else if (readyTimerLoaded) {
      readyTimerWin.webContents.send('overlay-state-push', {
        kind: 'ready-timer',
        ...latestReadyTimerPayload,
      });
      if (!readyTimerWin.isVisible()) {
        readyTimerWin.show();
        readyTimerWin.moveTop();
      }
    }

    return { ok: true, external: true };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
});

ipcMain.on('ready-timer-overlay-action', (_event, payload) => {
  const act = payload && (payload.type || payload.action);
  if (!act) return;
  if (act === 'resize-window') {
    if (readyTimerWin && !readyTimerWin.isDestroyed() && (!activeOverlayDrag || activeOverlayDrag.kind !== 'ready-timer')) {
      const w = Math.max(196, Math.min(940, Math.round(payload.width || 340)));
      const h = Math.max(58, Math.min(680, Math.round(payload.height || 120)));
      try {
        const b = readyTimerWin.getBounds();
        if (Math.abs(b.width - w) > 2 || Math.abs(b.height - h) > 2) {
          readyTimerWin.setBounds({ x: b.x, y: b.y, width: w, height: h });
        }
      } catch {
        // ignore
      }
    }
    return;
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('ready-timer-action-from-overlay', {
      ...payload,
      type: act,
      action: act,
    });
  }
});

// Синхронизация выносного окна «Условия конкурентов» (в развёрнутом и свёрнутом состоянии) за пределами главного окна
ipcMain.handle('competitors-sync-window', async (_event, payload) => {
  try {
    const { isOpen = false, isDetached = false } = payload || {};
    latestCompetitorsPayload = { isOpen, isDetached };
    const overlayPreload = getOverlayPreloadPath();
    const shouldShowExternal = Boolean(isOpen && isDetached);

    if (!shouldShowExternal) {
      if (competitorsWin && !competitorsWin.isDestroyed()) {
        try {
          const b = competitorsWin.getBounds();
          lastCompetitorsPos = { x: b.x, y: b.y };
        } catch {
          // ignore
        }
        competitorsClosingProgrammatically = true;
        competitorsWin.close();
      }
      competitorsWin = null;
      competitorsLoaded = false;
      return { ok: true, external: true };
    }

    if (!competitorsWin || competitorsWin.isDestroyed()) {
      competitorsLoaded = false;
      competitorsClosingProgrammatically = false;
      let startX = 160;
      let startY = 84;
      if (lastCompetitorsPos) {
        const safePos = clampPositionToDisplays(lastCompetitorsPos.x, lastCompetitorsPos.y, 400, 620);
        startX = safePos.x;
        startY = safePos.y;
      } else {
        try {
          const refBounds = mainWindow && !mainWindow.isDestroyed() ? mainWindow.getBounds() : null;
          const wa = refBounds
            ? screen.getDisplayMatching(refBounds).workArea
            : screen.getPrimaryDisplay().workArea;
          startX = refBounds
            ? Math.min(wa.x + wa.width - 420, Math.max(wa.x + 12, refBounds.x + refBounds.width - 416))
            : wa.x + wa.width - 416;
          startY = refBounds
            ? Math.max(wa.y + 12, refBounds.y + 76)
            : wa.y + 76;
        } catch {
          // ignore
        }
      }

      competitorsWin = new BrowserWindow({
        x: Math.round(startX),
        y: Math.round(startY),
        width: 400,
        height: 620,
        frame: false,
        thickFrame: false,
        transparent: true,
        backgroundColor: '#00000000',
        autoHideMenuBar: true,
        alwaysOnTop: true,
        skipTaskbar: true,
        resizable: true,
        maximizable: false,
        minimizable: false,
        fullscreenable: false,
        movable: true,
        hasShadow: false,
        show: false,
        webPreferences: {
          preload: overlayPreload,
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: false,
        },
      });
      configureFramelessOverlayWindow(competitorsWin);

      const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
      if (isDev && process.env.VITE_DEV_SERVER_URL) {
        try {
          const devUrl = new URL(process.env.VITE_DEV_SERVER_URL);
          devUrl.searchParams.set('detachedWidget', 'competitors');
          competitorsWin.loadURL(devUrl.toString()).catch(() => {});
        } catch {
          competitorsWin.loadURL('http://localhost:3000/?detachedWidget=competitors').catch(() => {});
        }
      } else {
        const targetIndexPath = startupResolution.indexPath;
        const fallbackIndexPath = path.join(__dirname, '../dist/index.html');
        competitorsWin.loadFile(targetIndexPath, { query: { detachedWidget: 'competitors' } }).catch(() => {
          competitorsWin.loadFile(fallbackIndexPath, { query: { detachedWidget: 'competitors' } }).catch(() => {
            competitorsWin.loadURL('http://localhost:3000/?detachedWidget=competitors').catch(() => {});
          });
        });
      }

      competitorsWin.webContents.on('did-finish-load', () => {
        competitorsLoaded = true;
        if (competitorsWin && !competitorsWin.isDestroyed()) {
          competitorsWin.show();
          try { competitorsWin.moveTop(); } catch {}
        }
      });
      setTimeout(() => {
        if (competitorsWin && !competitorsWin.isDestroyed() && !competitorsWin.isVisible()) {
          competitorsWin.show();
        }
      }, 650);

      competitorsWin.on('blur', () => {
        if (activeOverlayDrag && activeOverlayDrag.kind === 'competitors') {
          activeOverlayDrag = null;
        }
      });

      competitorsWin.on('closed', () => {
        const wasProgrammatic = competitorsClosingProgrammatically;
        competitorsClosingProgrammatically = false;
        competitorsWin = null;
        competitorsLoaded = false;
        if (!wasProgrammatic && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('competitors-action-from-overlay', {
            type: 'close',
            action: 'close',
          });
        }
      });
    } else if (competitorsLoaded) {
      if (!competitorsWin.isVisible()) {
        competitorsWin.show();
        competitorsWin.moveTop();
      }
    }

    return { ok: true, external: true };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
});

ipcMain.on('competitors-overlay-action', (event, payload) => {
  const act = payload && (payload.type || payload.action);
  if (!act) return;

  if (act === 'resize-window') {
    if (competitorsWin && !competitorsWin.isDestroyed() && (!activeOverlayDrag || activeOverlayDrag.kind !== 'competitors')) {
      const w = Math.max(76, Math.min(840, Math.round(payload.width || 400)));
      const h = Math.max(120, Math.min(860, Math.round(payload.height || 620)));
      try {
        const b = competitorsWin.getBounds();
        if (Math.abs(b.width - w) > 2 || Math.abs(b.height - h) > 2) {
          competitorsWin.setBounds({ x: b.x, y: b.y, width: w, height: h });
        }
      } catch {
        // ignore
      }
    }
    return;
  }

  if (act === 'state-updated') {
    const senderId = event.sender.id;
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.id !== senderId) {
      mainWindow.webContents.send('competitors-action-from-overlay', {
        type: 'state-updated',
        action: 'state-updated',
      });
    }
    if (competitorsWin && !competitorsWin.isDestroyed() && competitorsWin.webContents.id !== senderId) {
      competitorsWin.webContents.send('competitors-action-from-overlay', {
        type: 'state-updated',
        action: 'state-updated',
      });
    }
    return;
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('competitors-action-from-overlay', {
      ...payload,
      type: act,
      action: act,
    });
  }
});

ipcMain.handle('tm-sync-window', async () => {
  if (!ENABLE_TM_MODULE) {
    return { ok: false, disabled: true };
  }
  return { ok: true };
});

ipcMain.on('tm-overlay-action', () => {
  if (!ENABLE_TM_MODULE) return;
});

ipcMain.handle('get-shell-info', async () => {
  const resPath = process.resourcesPath || '';
  return {
    execPath: process.execPath,
    exeDir: startupResolution.exeDir || getExecutableDir(),
    resourcesPath: resPath,
    appAsarPath: resPath ? path.join(resPath, 'app.asar') : '',
    activeUpdateAsar: startupResolution.activeUpdateAsar || null,
    builtVersion: startupResolution.builtVersion || '3.0.0',
    activeVersion: startupResolution.activeVersion || startupResolution.builtVersion || '3.0.0',
    updateSource: startupResolution.updateSource || 'builtin',
    isPortable: Boolean(
      process.env.PORTABLE_EXECUTABLE_DIR || process.env.PORTABLE_EXECUTABLE_FILE
    ),
    hasExternalOverlays: true,
    tmModuleEnabled: ENABLE_TM_MODULE,
    buildTag: `${startupResolution.activeVersion || '3.0.0'}-portable`,
  };
});

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  stopWin32MouseHook();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
})();


