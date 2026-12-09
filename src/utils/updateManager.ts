/**
 * Менеджер пакетов обновлений для рабочего места МТС
 * Загружает и публикует бинарный архив Electron ASAR (update.asar)
 * для портативного приложения MTC_MNP.exe.
 */

import { publishUpdatePackageToNetworkFolder } from './urmStatSync';

export const MTS_VERSIONING_RULES = {
  patch: 'Мелкое обновление (3-я цифра, e.g. 2.7.1): точечные фиксы, стили, анимации, мелкие правки UI',
  minor: 'Крупное обновление (2-я цифра, e.g. 2.8.0): новые разделы, блоки, системный функционал',
  major: 'Глобальное обновление (1-я цифра, e.g. 3.0.0): глобальный редизайн, новая архитектура платформы',
} as const;

export interface UpdateChangeItem {
  type: 'feature' | 'update' | 'fix' | 'system';
  title: string;
  desc: string;
}

export interface MtsUpdatePackage {
  format: 'mts-urm-asar-package';
  formatVersion: number;
  appId: string;
  version: string;
  releaseDate: string;
  releaseDateFormatted: string;
  title: string;
  description: string;
  changes: UpdateChangeItem[];
  bundle?: {
    js?: string;
    css?: string;
  };
  clientPatch?: {
    enableNumbersAccountingDefault?: boolean;
    targetVersion?: string;
    changelogCount?: number;
    [key: string]: unknown;
  };
  checksum?: string;
}

export const CURRENT_APP_VERSION = '3.0.0';
export const CURRENT_RELEASE_DATE = '9 декабря 2026';

export const CURRENT_UPDATE_PACKAGE: MtsUpdatePackage = {
  format: 'mts-urm-asar-package',
  formatVersion: 1,
  appId: 'mts-mnp-urm',
  version: CURRENT_APP_VERSION,
  releaseDate: '2026-12-09',
  releaseDateFormatted: CURRENT_RELEASE_DATE,
  title: 'Обновление v3.0.0 BETA — Единая сеть и роли',
  description:
    'Релиз v3.0.0 BETA: единая сеть и трёхуровневые роли (Эксперт → ВС → РГ), обмен карточками клиентов и условиями конкурентов по локальной сети УРМ, статистика группы с антифродом после 00:00 МСК, база конкурентов, умная «Капля» и выносные окна «Калька» и «Таймер Ready» поверх всех программ.',
  changes: [
    {
      type: 'feature',
      title: 'Профиль и единые роли (Эксперт → ВС → РГ)',
      desc: 'Автовход по учётной записи Windows и единая иерархия доступа в сетевом реестре УРМ.',
    },
    {
      type: 'feature',
      title: 'Обмен карточками и конкурентами по локальной сети',
      desc: 'Быстрая отправка контактов и условий тарифов коллегам с Избранным и мгновенным push-уведомлением.',
    },
    {
      type: 'update',
      title: 'Статистика группы и антифрод в 00:00 МСК',
      desc: 'Сводные таблицы День, Месяц и Норма с едиными порогами конверсии и автоматическим маскированием после 00:00 МСК.',
    },
    {
      type: 'feature',
      title: 'Умная «Капля», «Калька» и «Таймер Ready» поверх окон',
      desc: 'Компактный док у края экрана, прозрачные зоны «Кальки» и автономный таймер готовности Always on Top.',
    },
    {
      type: 'system',
      title: 'Бинарный пакет обновления update.asar',
      desc: 'Установка на рабочие места УРМ выполняется автоматически из сетевой папки или рядом с MTC_MNP.exe.',
    },
  ],
  clientPatch: {
    enableNumbersAccountingDefault: true,
    targetVersion: CURRENT_APP_VERSION,
    changelogCount: 64,
  },
  checksum: 'sha256-mts-urm-3.0.0-asar-verified',
};

/**
 * Получить текущую установленную версию приложения
 */
export function getInstalledAppVersion(): string {
  try {
    const installed = localStorage.getItem('mts_app_installed_version');
    if (installed) return installed;
  } catch {
    //
  }
  return CURRENT_APP_VERSION;
}

/**
 * Загрузка валидного бинарного архива update.asar в память
 */
export async function fetchUpdateAsarBuffer(
  targetName: 'update.asar' | 'app.asar' | '2.9.0.asar' = 'update.asar'
): Promise<ArrayBuffer> {
  const isLocalFileProtocol =
    typeof window !== 'undefined' && window.location.protocol === 'file:';

  const candidateBases = isLocalFileProtocol
    ? [
        'https://ais-dev-3td7hn2fivt2raepif3jcs-419495197021.us-east1.run.app',
        'https://ais-pre-3td7hn2fivt2raepif3jcs-419495197021.us-east1.run.app',
        'https://ais-dev-ieqxiwj5sgc5fo7g7ryqkc-727120223819.us-west2.run.app',
        'https://ais-pre-ieqxiwj5sgc5fo7g7ryqkc-727120223819.us-west2.run.app',
      ]
    : [''];

  let validBuffer: ArrayBuffer | null = null;
  let lastErrorText = '';

  for (const baseOrigin of candidateBases) {
    const downloadUrl = `${baseOrigin}/${targetName}?v=${CURRENT_APP_VERSION}&t=${Date.now()}`;
    try {
      const response = await fetch(downloadUrl, {
        method: 'GET',
        cache: 'no-store',
      });

      if (!response.ok) {
        lastErrorText = `HTTP ${response.status}`;
        continue;
      }

      const buffer = await response.arrayBuffer();
      const bytes = new Uint8Array(buffer);

      // Проверяем заголовок настоящего бинарного ASAR (04 00 00 00) и размер > 500 КБ
      const isValidAsar =
        bytes.byteLength > 500 * 1024 &&
        bytes[0] === 4 &&
        bytes[1] === 0 &&
        bytes[2] === 0 &&
        bytes[3] === 0;

      if (!isValidAsar) {
        lastErrorText = `Некорректный формат или неполный файл (${Math.round(bytes.byteLength / 1024)} КБ)`;
        continue;
      }

      validBuffer = buffer;
      break;
    } catch (err) {
      lastErrorText = err instanceof Error ? err.message : 'Сетевая ошибка загрузки';
    }
  }

  if (!validBuffer) {
    if (isLocalFileProtocol) {
      throw new Error(
        'Для обновления на УРМ скопируйте файл update.asar в папку updates сетевой папки или рядом с MTC_MNP.exe'
      );
    }
    throw new Error(
      `Не удалось скачать ${targetName}${lastErrorText ? ` (${lastErrorText})` : ''}. Попробуйте скачать через веб-версию в браузере.`
    );
  }

  return validBuffer;
}

/**
 * Скачивание бинарного архива update.asar для обновления настольного приложения MTC_MNP.exe
 */
export async function downloadAsarFile(
  targetName: 'update.asar' | 'app.asar' | '2.9.0.asar' = 'update.asar'
): Promise<number> {
  const validBuffer = await fetchUpdateAsarBuffer(targetName);

  const blob = new Blob([validBuffer], { type: 'application/octet-stream' });
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = targetName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    if (link.parentNode) {
      link.parentNode.removeChild(link);
    }
    URL.revokeObjectURL(blobUrl);
  }, 10000);

  return validBuffer.byteLength;
}

/**
 * Публикация update.asar и version.json в сетевую папку УРМ (<сетевая_папка>/updates/)
 */
export async function publishUpdateAsarToNetworkFolder(folderPath?: string): Promise<{
  targetPath?: string;
  version?: string;
  sizeBytes?: number;
}> {
  let buffer: ArrayBuffer | null = null;
  try {
    buffer = await fetchUpdateAsarBuffer('update.asar');
  } catch {
    // В закрытом контуре УРМ (file://) Electron возьмёт локальный update.asar или ресурсы рядом с .exe
    buffer = null;
  }

  const res = await publishUpdatePackageToNetworkFolder({
    buffer,
    version: CURRENT_APP_VERSION,
    buildTime: Date.now(),
    folderPath,
  });

  if (!res.ok) {
    throw new Error(res.error || 'Не удалось выложить update.asar в сетевую папку');
  }

  return {
    targetPath: res.targetPath,
    version: res.version || CURRENT_APP_VERSION,
    sizeBytes: res.sizeBytes,
  };
}
