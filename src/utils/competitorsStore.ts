import {
  KbImageAsset,
  compressAndStoreScreenshot,
  getAllImageAssetsMapFromIdb,
} from './knowledgeBaseSync';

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

export { getAllImageAssetsMapFromIdb };
export type { KbImageAsset };
