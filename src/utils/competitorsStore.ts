import {
  KbImageAsset,
  compressAndStoreScreenshot,
  getAllImageAssetsMapFromIdb,
  saveImageAssetToIdb,
} from './knowledgeBaseSync';
import {
  getDirectoryHandleFromIdb,
  hasNativeUrmIpcBridge,
  loadUrmSyncConfig,
} from './urmStatSync';

export interface CompetitorOperatorItem {
  id: string;
  name: string;
  logoSrc: string;
  pinned: boolean;
  hidden: boolean;
  notesText: string;
  imageIds: string[];
}

export type CompetitorsDockSide = 'left' | 'right';

export interface CompetitorsUiState {
  side: CompetitorsDockSide;
  isCollapsed: boolean;
  selectedOperatorId: string | null;
}

const STORAGE_COMPETITORS_ITEMS_KEY = 'mts_mnp_competitor_operators_v2';
const STORAGE_COMPETITORS_UI_KEY = 'mts_mnp_competitor_ui_v2';
const STORAGE_COMPETITORS_NET_REV_KEY = 'mts_mnp_competitors_net_rev_v1';
const COMPETITORS_MANIFEST_FILENAME = 'stat_mnp_competitors_v1.mtsstat';
const SHARED_IMG_PREFIX = 'kb_img_';
const SHARED_IMG_EXT = '.mtsstat';

export interface CompetitorsNetworkManifest {
  version: 1;
  revision: number;
  updatedAt: number;
  updatedBy: string;
  operators: CompetitorOperatorItem[];
}

interface ElectronCompetitorsBridge {
  urmSyncWrite?: (
    folderPath: string,
    fileName: string,
    content: string
  ) => Promise<{ ok: boolean; error?: string }>;
  urmSyncReadAll?: (
    folderPath: string
  ) => Promise<{
    ok: boolean;
    files?: { fileName?: string; name?: string; content: string; mtimeMs?: number }[];
    error?: string;
  }>;
}

function getElectronCompetitorsBridge(): ElectronCompetitorsBridge | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { electronAPI?: ElectronCompetitorsBridge }).electronAPI || null;
}

async function ensureCompetitorsDirPermission(
  handle: FileSystemDirectoryHandle,
  mode: 'read' | 'readwrite',
  allowPrompt: boolean
): Promise<boolean> {
  try {
    const h = handle as unknown as {
      queryPermission?: (opts: { mode: string }) => Promise<string>;
      requestPermission?: (opts: { mode: string }) => Promise<string>;
    };
    if (typeof h.queryPermission === 'function') {
      const status = await h.queryPermission({ mode });
      if (status === 'granted') return true;
    }
    if (allowPrompt && typeof h.requestPermission === 'function') {
      const status = await h.requestPermission({ mode });
      return status === 'granted';
    }
    return typeof h.queryPermission !== 'function';
  } catch {
    return false;
  }
}

export const COMPETITOR_OPERATORS_DEFAULT: CompetitorOperatorItem[] = [
  {
    id: 'yandex',
    name: 'Яндекс Мобайл',
    logoSrc: 'assets/aistudio/yandex_fd465318.png',
    pinned: false,
    hidden: false,
    notesText: '',
    imageIds: [],
  },
  {
    id: 'alfa',
    name: 'Альфа Мобайл',
    logoSrc: 'assets/aistudio/alfa_95cab5a9.png',
    pinned: false,
    hidden: false,
    notesText: '',
    imageIds: [],
  },
  {
    id: 'gazprom',
    name: 'Газпром Мобайл',
    logoSrc: 'assets/aistudio/gazprombank_f55d9d76.png',
    pinned: false,
    hidden: false,
    notesText: '',
    imageIds: [],
  },
  {
    id: 'beeline',
    name: 'Билайн',
    logoSrc: 'assets/aistudio/beeline_a83f0c98.png',
    pinned: false,
    hidden: false,
    notesText: '',
    imageIds: [],
  },
  {
    id: 'yota',
    name: 'Yota',
    logoSrc: 'assets/aistudio/yota_98daa4bd.png',
    pinned: false,
    hidden: false,
    notesText: '',
    imageIds: [],
  },
  {
    id: 'tmobile',
    name: 'Т-мобайл',
    logoSrc: 'assets/aistudio/tbank_e7c71178.png',
    pinned: false,
    hidden: false,
    notesText: '',
    imageIds: [],
  },
  {
    id: 'vtb',
    name: 'ВТБ мобайл',
    logoSrc: 'assets/aistudio/vtb_568bcaad.png',
    pinned: false,
    hidden: false,
    notesText: '',
    imageIds: [],
  },
  {
    id: 't2',
    name: 'Т2',
    logoSrc: 'assets/aistudio/t2_2f16c63a.png',
    pinned: false,
    hidden: false,
    notesText: '',
    imageIds: [],
  },
  {
    id: 'megafon',
    name: 'Мегафон',
    logoSrc: 'assets/aistudio/megafon_75712b30.png',
    pinned: false,
    hidden: false,
    notesText: '',
    imageIds: [],
  },
  {
    id: 'sber',
    name: 'Сбер Мобайл',
    logoSrc: 'assets/aistudio/sber_5ccd6b70.png',
    pinned: false,
    hidden: false,
    notesText: '',
    imageIds: [],
  },
];

function emitCompetitorsSyncEvent() {
  if (typeof window === 'undefined') return;
  window.setTimeout(() => {
    window.dispatchEvent(new CustomEvent('mts-competitors-updated'));
  }, 0);
  const api = (window as unknown as {
    electronAPI?: {
      competitorsSendAction?: (payload: Record<string, unknown>) => void;
    };
  }).electronAPI;
  if (api?.competitorsSendAction) {
    try {
      api.competitorsSendAction({ type: 'state-updated' });
    } catch {
      // ignore
    }
  }
}

export function loadCompetitorOperators(): CompetitorOperatorItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_COMPETITORS_ITEMS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const byId = new Map<string, CompetitorOperatorItem>();
        const defaultsById = new Map(COMPETITOR_OPERATORS_DEFAULT.map((d) => [d.id, d]));

        for (const item of parsed) {
          if (!item || typeof item.id !== 'string') continue;
          const def = defaultsById.get(item.id);
          if (!def) continue;
          byId.set(item.id, {
            id: def.id,
            name: def.name,
            logoSrc: def.logoSrc,
            pinned: Boolean(item.pinned),
            hidden: Boolean(item.hidden),
            notesText: typeof item.notesText === 'string' ? item.notesText : '',
            imageIds: Array.isArray(item.imageIds)
              ? item.imageIds.filter((x: unknown): x is string => typeof x === 'string')
              : [],
          });
        }

        // Добавляем недостающих операторов из эталона (если список обновился)
        const result = Array.from(byId.values());
        for (const def of COMPETITOR_OPERATORS_DEFAULT) {
          if (!byId.has(def.id)) {
            result.push({ ...def });
          }
        }
        return result;
      }
    }
  } catch {
    // ignore
  }
  return COMPETITOR_OPERATORS_DEFAULT.map((op) => ({ ...op }));
}

export function saveCompetitorOperators(items: CompetitorOperatorItem[]): void {
  try {
    localStorage.setItem(STORAGE_COMPETITORS_ITEMS_KEY, JSON.stringify(items));
    emitCompetitorsSyncEvent();
  } catch {
    // ignore
  }
}

export function loadCompetitorsUiState(): CompetitorsUiState {
  try {
    const raw = localStorage.getItem(STORAGE_COMPETITORS_UI_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        side: parsed?.side === 'left' ? 'left' : 'right',
        isCollapsed: Boolean(parsed?.isCollapsed),
        selectedOperatorId:
          typeof parsed?.selectedOperatorId === 'string' ? parsed.selectedOperatorId : null,
      };
    }
  } catch {
    // ignore
  }
  return {
    side: 'right',
    isCollapsed: false,
    selectedOperatorId: COMPETITOR_OPERATORS_DEFAULT[0].id,
  };
}

export function saveCompetitorsUiState(next: CompetitorsUiState): void {
  try {
    localStorage.setItem(STORAGE_COMPETITORS_UI_KEY, JSON.stringify(next));
    emitCompetitorsSyncEvent();
  } catch {
    // ignore
  }
}

/** Перемещение/перестановка двух логотипов местами при свободном перетаскивании */
export function reorderCompetitorOperators(fromId: string, toId: string): CompetitorOperatorItem[] {
  if (!fromId || !toId || fromId === toId) return loadCompetitorOperators();
  const list = loadCompetitorOperators();
  const fromIdx = list.findIndex((o) => o.id === fromId);
  const toIdx = list.findIndex((o) => o.id === toId);
  if (fromIdx === -1 || toIdx === -1) return list;

  const updated = [...list];
  const [moved] = updated.splice(fromIdx, 1);
  updated.splice(toIdx, 0, moved);
  saveCompetitorOperators(updated);
  return updated;
}

/** Закрепить или открепить логотип */
export function togglePinCompetitorOperator(operatorId: string): CompetitorOperatorItem[] {
  const list = loadCompetitorOperators();
  const target = list.find((o) => o.id === operatorId);
  if (!target) return list;
  const nextPinned = !target.pinned;

  const updated = list.map((o) =>
    o.id === operatorId
      ? {
          ...o,
          pinned: nextPinned,
          hidden: nextPinned ? false : o.hidden,
        }
      : o
  );

  // Закреплённые логотипы аккуратно группируем в начале списка
  const pinnedList = updated.filter((o) => o.pinned);
  const unpinnedList = updated.filter((o) => !o.pinned);
  const finalList = [...pinnedList, ...unpinnedList];
  saveCompetitorOperators(finalList);
  return finalList;
}

/** Скрыть или показать логотип */
export function toggleHideCompetitorOperator(operatorId: string): CompetitorOperatorItem[] {
  const list = loadCompetitorOperators();
  const updated = list.map((o) =>
    o.id === operatorId
      ? {
          ...o,
          hidden: !o.hidden,
          pinned: !o.hidden ? false : o.pinned,
        }
      : o
  );
  saveCompetitorOperators(updated);
  return updated;
}

/** Обновить текстовое описание условий оператора */
export function updateCompetitorNotes(operatorId: string, notesText: string): CompetitorOperatorItem[] {
  const list = loadCompetitorOperators();
  const updated = list.map((o) => (o.id === operatorId ? { ...o, notesText } : o));
  saveCompetitorOperators(updated);
  return updated;
}

/** Прикрепить скриншот к выбранному оператору */
export async function attachScreenshotToCompetitor(
  operatorId: string,
  fileOrBlob: Blob
): Promise<{ operators: CompetitorOperatorItem[]; asset: KbImageAsset }> {
  const asset = await compressAndStoreScreenshot(fileOrBlob, 'personal', '', '');
  const list = loadCompetitorOperators();
  const updated = list.map((o) =>
    o.id === operatorId && !o.imageIds.includes(asset.id)
      ? { ...o, imageIds: [...o.imageIds, asset.id] }
      : o
  );
  saveCompetitorOperators(updated);
  return { operators: updated, asset };
}

/** Заменить существующий скриншот у оператора на новый */
export async function replaceScreenshotInCompetitor(
  operatorId: string,
  oldImageId: string,
  fileOrBlob: Blob
): Promise<{ operators: CompetitorOperatorItem[]; asset: KbImageAsset }> {
  const asset = await compressAndStoreScreenshot(fileOrBlob, 'personal', '', '');
  const list = loadCompetitorOperators();
  const updated = list.map((o) => {
    if (o.id !== operatorId) return o;
    const nextIds = o.imageIds.map((id) => (id === oldImageId ? asset.id : id));
    const uniqueIds = Array.from(new Set(nextIds));
    return { ...o, imageIds: uniqueIds };
  });
  saveCompetitorOperators(updated);
  return { operators: updated, asset };
}

/** Удалить скриншот у оператора */
export function removeScreenshotFromCompetitor(
  operatorId: string,
  imageId: string
): CompetitorOperatorItem[] {
  const list = loadCompetitorOperators();
  const updated = list.map((o) =>
    o.id === operatorId ? { ...o, imageIds: o.imageIds.filter((id) => id !== imageId) } : o
  );
  saveCompetitorOperators(updated);
  return updated;
}

/**
 * Публикация условий конкурентов (тексты и скриншоты) в общую сетевую папку (для ВС / РГ)
 */
export async function publishCompetitorsToNetworkFolder(
  authorName: string
): Promise<{ ok: boolean; uploadedImages: number; revision: number; error?: string }> {
  try {
    const urmConfig = loadUrmSyncConfig();
    if (!urmConfig.isSupervisorReader) {
      return {
        ok: false,
        uploadedImages: 0,
        revision: 0,
        error: 'Общая рассылка по сети доступна только руководителю',
      };
    }

    const operators = loadCompetitorOperators();
    const hasAnyContent = operators.some(
      (op) => op.notesText.trim().length > 0 || (op.imageIds && op.imageIds.length > 0)
    );
    if (!hasAnyContent) {
      return {
        ok: false,
        uploadedImages: 0,
        revision: 0,
        error: 'Добавьте описание или скриншот перед отправкой в сеть',
      };
    }

    const localImagesMap = await getAllImageAssetsMapFromIdb();

    const neededImageIds = Array.from(
      new Set(operators.flatMap((op) => op.imageIds || []))
    );

    const now = Date.now();
    const cleanAuthor = authorName.trim() || urmConfig.operatorName?.trim() || 'Руководитель';
    const manifest: CompetitorsNetworkManifest = {
      version: 1,
      revision: now,
      updatedAt: now,
      updatedBy: cleanAuthor,
      operators,
    };

    let uploadedImages = 0;
    const dirHandle = await getDirectoryHandleFromIdb();

    if (dirHandle && (await ensureCompetitorsDirPermission(dirHandle, 'readwrite', true))) {
      for (const imgId of neededImageIds) {
        const asset = localImagesMap[imgId];
        if (!asset) continue;
        const imgFileName = `${SHARED_IMG_PREFIX}${asset.id}${SHARED_IMG_EXT}`;
        let alreadyExists = false;
        try {
          await dirHandle.getFileHandle(imgFileName, { create: false });
          alreadyExists = true;
        } catch {
          alreadyExists = false;
        }
        if (!alreadyExists) {
          const fh = await dirHandle.getFileHandle(imgFileName, { create: true });
          const writable = await fh.createWritable();
          await writable.write(JSON.stringify(asset));
          await writable.close();
          uploadedImages++;
        }
      }

      const manifestHandle = await dirHandle.getFileHandle(COMPETITORS_MANIFEST_FILENAME, {
        create: true,
      });
      const writable = await manifestHandle.createWritable();
      await writable.write(JSON.stringify(manifest, null, 2));
      await writable.close();

      try {
        localStorage.setItem(STORAGE_COMPETITORS_NET_REV_KEY, String(manifest.revision));
      } catch {
        // ignore
      }
      return { ok: true, uploadedImages, revision: manifest.revision };
    }

    const folderPath = urmConfig.networkFolderPath.trim();
    if (hasNativeUrmIpcBridge() && folderPath) {
      const api = getElectronCompetitorsBridge();
      if (!api || !api.urmSyncWrite || !api.urmSyncReadAll) {
        return {
          ok: false,
          uploadedImages: 0,
          revision: manifest.revision,
          error: 'IPC мост недоступен',
        };
      }

      const existingRead = await api.urmSyncReadAll(folderPath);
      const existingNames = new Set(
        (existingRead.files || []).map((f) => f.fileName || f.name || '')
      );

      for (const imgId of neededImageIds) {
        const asset = localImagesMap[imgId];
        if (!asset) continue;
        const imgFileName = `${SHARED_IMG_PREFIX}${asset.id}${SHARED_IMG_EXT}`;
        if (!existingNames.has(imgFileName)) {
          const wRes = await api.urmSyncWrite(folderPath, imgFileName, JSON.stringify(asset));
          if (wRes.ok) uploadedImages++;
        }
      }

      const mRes = await api.urmSyncWrite(
        folderPath,
        COMPETITORS_MANIFEST_FILENAME,
        JSON.stringify(manifest, null, 2)
      );
      if (!mRes.ok) {
        return {
          ok: false,
          uploadedImages,
          revision: manifest.revision,
          error: mRes.error || 'Не удалось записать манифест в сетевую папку',
        };
      }

      try {
        localStorage.setItem(STORAGE_COMPETITORS_NET_REV_KEY, String(manifest.revision));
      } catch {
        // ignore
      }
      return { ok: true, uploadedImages, revision: manifest.revision };
    }

    return {
      ok: false,
      uploadedImages: 0,
      revision: manifest.revision,
      error: 'Сетевая папка не подключена. Укажите путь в «Статистика группы → Настройки».',
    };
  } catch (err) {
    return {
      ok: false,
      uploadedImages: 0,
      revision: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Проверка и подхват обновлений условий конкурентов из общей сетевой папки
 * без потери личных настроек сотрудника (pinned, hidden)
 */
export async function pullCompetitorsFromNetworkFolder(): Promise<{
  ok: boolean;
  updated: boolean;
  downloadedImages: number;
  revision?: number;
  author?: string;
  error?: string;
}> {
  try {
    const urmConfig = loadUrmSyncConfig();
    const localImagesMap = await getAllImageAssetsMapFromIdb();
    const dirHandle = await getDirectoryHandleFromIdb();

    let incomingManifest: CompetitorsNetworkManifest | null = null;
    let downloadedImages = 0;

    if (dirHandle && (await ensureCompetitorsDirPermission(dirHandle, 'read', false))) {
      try {
        const fh = await dirHandle.getFileHandle(COMPETITORS_MANIFEST_FILENAME, { create: false });
        const file = await fh.getFile();
        const text = await file.text();
        incomingManifest = JSON.parse(text) as CompetitorsNetworkManifest;
      } catch {
        return { ok: true, updated: false, downloadedImages: 0 };
      }

      const localRev = Number(localStorage.getItem(STORAGE_COMPETITORS_NET_REV_KEY) || '0') || 0;
      if (!incomingManifest || !incomingManifest.revision || incomingManifest.revision <= localRev) {
        return { ok: true, updated: false, downloadedImages: 0 };
      }

      const neededImageIds = Array.from(
        new Set((incomingManifest.operators || []).flatMap((op) => op.imageIds || []))
      );
      for (const imgId of neededImageIds) {
        if (localImagesMap[imgId]) continue;
        const imgFileName = `${SHARED_IMG_PREFIX}${imgId}${SHARED_IMG_EXT}`;
        try {
          const imgFh = await dirHandle.getFileHandle(imgFileName, { create: false });
          const imgFile = await imgFh.getFile();
          const rawImg = await imgFile.text();
          const parsedAsset = JSON.parse(rawImg) as KbImageAsset;
          if (parsedAsset && parsedAsset.id && parsedAsset.dataUrl) {
            await saveImageAssetToIdb({ ...parsedAsset, origin: 'team' });
            downloadedImages++;
          }
        } catch {
          // файл может быть ещё в процессе дозаписи
        }
      }
    } else if (hasNativeUrmIpcBridge() && urmConfig.networkFolderPath.trim()) {
      const api = getElectronCompetitorsBridge();
      if (!api || !api.urmSyncReadAll) {
        return { ok: false, updated: false, downloadedImages: 0, error: 'IPC мост недоступен' };
      }
      const res = await api.urmSyncReadAll(urmConfig.networkFolderPath.trim());
      if (!res.ok) {
        return { ok: false, updated: false, downloadedImages: 0, error: res.error };
      }

      const manifestFile = (res.files || []).find(
        (f) => (f.fileName || f.name || '') === COMPETITORS_MANIFEST_FILENAME
      );
      if (!manifestFile || !manifestFile.content) {
        return { ok: true, updated: false, downloadedImages: 0 };
      }

      incomingManifest = JSON.parse(manifestFile.content) as CompetitorsNetworkManifest;
      const localRev = Number(localStorage.getItem(STORAGE_COMPETITORS_NET_REV_KEY) || '0') || 0;
      if (!incomingManifest || !incomingManifest.revision || incomingManifest.revision <= localRev) {
        return { ok: true, updated: false, downloadedImages: 0 };
      }

      const neededImageIds = Array.from(
        new Set((incomingManifest.operators || []).flatMap((op) => op.imageIds || []))
      );
      for (const imgId of neededImageIds) {
        if (localImagesMap[imgId]) continue;
        const imgFileName = `${SHARED_IMG_PREFIX}${imgId}${SHARED_IMG_EXT}`;
        const foundImg = (res.files || []).find(
          (f) => (f.fileName || f.name || '') === imgFileName
        );
        if (foundImg && foundImg.content) {
          try {
            const parsedAsset = JSON.parse(foundImg.content) as KbImageAsset;
            if (parsedAsset && parsedAsset.id && parsedAsset.dataUrl) {
              await saveImageAssetToIdb({ ...parsedAsset, origin: 'team' });
              downloadedImages++;
            }
          } catch {
            // ignore malformed
          }
        }
      }
    } else {
      return { ok: false, updated: false, downloadedImages: 0, error: 'Сетевая папка не подключена' };
    }

    if (!incomingManifest || !Array.isArray(incomingManifest.operators)) {
      return { ok: true, updated: false, downloadedImages: 0 };
    }

    const localOperators = loadCompetitorOperators();
    const remoteById = new Map(incomingManifest.operators.map((op) => [op.id, op]));

    const mergedOperators = localOperators.map((localOp) => {
      const remoteOp = remoteById.get(localOp.id);
      if (!remoteOp) return localOp;
      const mergedImageIds = Array.from(
        new Set([...(localOp.imageIds || []), ...(remoteOp.imageIds || [])])
      );
      return {
        ...localOp,
        notesText: typeof remoteOp.notesText === 'string' ? remoteOp.notesText : localOp.notesText,
        imageIds: mergedImageIds,
      };
    });

    try {
      localStorage.setItem(STORAGE_COMPETITORS_NET_REV_KEY, String(incomingManifest.revision));
    } catch {
      // ignore
    }
    saveCompetitorOperators(mergedOperators);

    return {
      ok: true,
      updated: true,
      downloadedImages,
      revision: incomingManifest.revision,
      author: incomingManifest.updatedBy,
    };
  } catch (err) {
    return {
      ok: false,
      updated: false,
      downloadedImages: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

const COMP_SHARE_PREFIX = 'stat_mnp_comp_share_';
const COMP_SHARE_EXT = '.mtsstat';
const STORAGE_PROCESSED_COMP_SHARES_KEY = 'mts_processed_comp_share_ids_v1';

export interface SharedCompetitorCardPacket {
  version: 1;
  packetId: string;
  operatorId: string;
  operatorName: string;
  notesText: string;
  images: KbImageAsset[];
  senderName: string;
  senderOperatorId: string;
  targetGroup: string;
  targetOperatorId: string;
  targetOperatorName: string;
  timestamp: number;
}

function loadProcessedCompShareIds(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_PROCESSED_COMP_SHARES_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return new Set(arr);
    }
  } catch {
    // ignore
  }
  return new Set();
}

function saveProcessedCompShareIds(set: Set<string>): void {
  try {
    localStorage.setItem(STORAGE_PROCESSED_COMP_SHARES_KEY, JSON.stringify(Array.from(set).slice(-120)));
  } catch {
    // ignore
  }
}

export async function sendCompetitorCardToNetworkFolder(params: {
  operator: CompetitorOperatorItem;
  senderName: string;
  senderOperatorId: string;
  targetGroup: string;
  targetOperatorId: string;
  targetOperatorName: string;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const { operator, senderName, senderOperatorId, targetGroup, targetOperatorId, targetOperatorName } = params;
    const localImagesMap = await getAllImageAssetsMapFromIdb();
    const images = (operator.imageIds || [])
      .map((id) => localImagesMap[id])
      .filter((a): a is KbImageAsset => Boolean(a && a.dataUrl));

    if (!operator.notesText.trim() && images.length === 0) {
      return { ok: false, error: 'Добавьте описание или скриншот перед отправкой' };
    }

    const packet: SharedCompetitorCardPacket = {
      version: 1,
      packetId: `comp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      operatorId: operator.id,
      operatorName: operator.name,
      notesText: operator.notesText || '',
      images,
      senderName: senderName.trim() || 'Коллега',
      senderOperatorId: senderOperatorId.trim(),
      targetGroup: targetGroup || 'all',
      targetOperatorId: targetOperatorId || 'all',
      targetOperatorName: targetOperatorName || 'Все сотрудники',
      timestamp: Date.now(),
    };

    const fileName = `${COMP_SHARE_PREFIX}${packet.packetId}${COMP_SHARE_EXT}`;
    const serialized = JSON.stringify(packet);

    const processed = loadProcessedCompShareIds();
    processed.add(packet.packetId);
    saveProcessedCompShareIds(processed);

    const dirHandle = await getDirectoryHandleFromIdb();
    if (dirHandle && (await ensureCompetitorsDirPermission(dirHandle, 'readwrite', true))) {
      const fh = await dirHandle.getFileHandle(fileName, { create: true });
      const writable = await fh.createWritable();
      await writable.write(serialized);
      await writable.close();
      return { ok: true };
    }

    const cfg = loadUrmSyncConfig();
    const folderPath = cfg.networkFolderPath.trim();
    const api = getElectronCompetitorsBridge();
    if (hasNativeUrmIpcBridge() && folderPath && api?.urmSyncWrite) {
      const res = await api.urmSyncWrite(folderPath, fileName, serialized);
      if (!res.ok) {
        return { ok: false, error: res.error || 'Не удалось записать файл в сетевую папку' };
      }
      return { ok: true };
    }

    return { ok: false, error: 'Сетевая папка не подключена' };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function pollCompetitorCardShares(
  myOperatorId: string,
  myFullName: string,
  myGroupName: string
): Promise<{ ok: boolean; received: SharedCompetitorCardPacket[] }> {
  try {
    const cfg = loadUrmSyncConfig();
    const dirHandle = await getDirectoryHandleFromIdb();
    const api = getElectronCompetitorsBridge() as (ElectronCompetitorsBridge & {
      urmSyncDelete?: (folderPath: string, fileName: string) => Promise<{ ok: boolean }>;
    }) | null;

    const myIdLower = myOperatorId.trim().toLowerCase();
    const myNameLower = myFullName.trim().toLowerCase();
    const myGroupLower = myGroupName.trim().toLowerCase();
    if (!myIdLower && !myNameLower) {
      return { ok: true, received: [] };
    }

    const candidates: { fileName: string; packet: SharedCompetitorCardPacket }[] = [];

    if (dirHandle && (await ensureCompetitorsDirPermission(dirHandle, 'read', false))) {
      const iter = (dirHandle as unknown as { values: () => AsyncIterable<FileSystemHandle> }).values();
      for await (const entry of iter) {
        if (entry.kind === 'file' && entry.name.startsWith(COMP_SHARE_PREFIX) && entry.name.endsWith(COMP_SHARE_EXT)) {
          try {
            const file = await (entry as FileSystemFileHandle).getFile();
            const parsed = JSON.parse(await file.text()) as SharedCompetitorCardPacket;
            if (parsed && parsed.packetId && parsed.operatorId) {
              candidates.push({ fileName: entry.name, packet: parsed });
            }
          } catch {
            // ignore
          }
        }
      }
    } else if (hasNativeUrmIpcBridge() && cfg.networkFolderPath.trim() && api?.urmSyncReadAll) {
      const res = await api.urmSyncReadAll(cfg.networkFolderPath.trim());
      if (!res.ok || !Array.isArray(res.files)) {
        return { ok: false, received: [] };
      }
      for (const f of res.files) {
        const fName = f.fileName || f.name || '';
        if (!fName.startsWith(COMP_SHARE_PREFIX) || !fName.endsWith(COMP_SHARE_EXT) || !f.content) continue;
        try {
          const parsed = JSON.parse(f.content) as SharedCompetitorCardPacket;
          if (parsed && parsed.packetId && parsed.operatorId) {
            candidates.push({ fileName: fName, packet: parsed });
          }
        } catch {
          // ignore
        }
      }
    } else {
      return { ok: true, received: [] };
    }

    if (candidates.length === 0) {
      return { ok: true, received: [] };
    }

    const processed = loadProcessedCompShareIds();
    const received: SharedCompetitorCardPacket[] = [];
    const now = Date.now();
    const TTL_MS = 24 * 60 * 60 * 1000;

    for (const item of candidates) {
      const pkt = item.packet;
      const isExpired = now - (pkt.timestamp || 0) > TTL_MS;

      if (!processed.has(pkt.packetId) && !isExpired) {
        const matchesGroup =
          !pkt.targetGroup ||
          pkt.targetGroup === 'all' ||
          (myGroupLower && pkt.targetGroup.toLowerCase() === myGroupLower) ||
          (myNameLower && pkt.targetGroup.toLowerCase() === myNameLower);

        const matchesPerson =
          !pkt.targetOperatorId ||
          pkt.targetOperatorId === 'all' ||
          (myIdLower && pkt.targetOperatorId.toLowerCase() === myIdLower) ||
          (myNameLower && (pkt.targetOperatorName || '').trim().toLowerCase() === myNameLower);

        if (matchesGroup && matchesPerson) {
          processed.add(pkt.packetId);
          for (const asset of pkt.images || []) {
            if (asset && asset.id && asset.dataUrl) {
              await saveImageAssetToIdb({ ...asset, origin: 'team' });
            }
          }
          const currentOps = loadCompetitorOperators();
          const incomingImgIds = (pkt.images || []).map((img) => img.id);
          const updatedOps = currentOps.map((op) => {
            if (op.id !== pkt.operatorId) return op;
            const mergedImgIds = Array.from(new Set([...(op.imageIds || []), ...incomingImgIds]));
            const nextNotes = pkt.notesText.trim() ? pkt.notesText : op.notesText;
            return {
              ...op,
              notesText: nextNotes,
              imageIds: mergedImgIds,
            };
          });
          saveCompetitorOperators(updatedOps);
          received.push(pkt);

          const isSingleRecipient = Boolean(pkt.targetOperatorId) && pkt.targetOperatorId !== 'all';
          if (isSingleRecipient) {
            if (dirHandle && (await ensureCompetitorsDirPermission(dirHandle, 'readwrite', false))) {
              const remover = dirHandle as unknown as { removeEntry?: (n: string) => Promise<void> };
              await remover.removeEntry?.(item.fileName).catch(() => {});
            } else if (api?.urmSyncDelete && cfg.networkFolderPath.trim()) {
              await api.urmSyncDelete(cfg.networkFolderPath.trim(), item.fileName).catch(() => {});
            }
          }
        }
      } else if (isExpired) {
        if (dirHandle && (await ensureCompetitorsDirPermission(dirHandle, 'readwrite', false))) {
          const remover = dirHandle as unknown as { removeEntry?: (n: string) => Promise<void> };
          await remover.removeEntry?.(item.fileName).catch(() => {});
        } else if (api?.urmSyncDelete && cfg.networkFolderPath.trim()) {
          await api.urmSyncDelete(cfg.networkFolderPath.trim(), item.fileName).catch(() => {});
        }
      }
    }

    if (received.length > 0) {
      saveProcessedCompShareIds(processed);
    }

    return { ok: true, received };
  } catch {
    return { ok: false, received: [] };
  }
}

export { getAllImageAssetsMapFromIdb };
export type { KbImageAsset };
