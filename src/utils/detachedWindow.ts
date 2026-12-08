interface DocumentPictureInPictureApi {
  requestWindow: (options?: {
    width?: number;
    height?: number;
    disallowReturnToOpener?: boolean;
  }) => Promise<Window>;
  window?: Window | null;
}

export interface DetachedSlotHandle {
  win: Window;
  container: HTMLDivElement;
  slotId: string;
}

type CloseListener = () => void;

// Единое компактное Always-on-Top окно Document Picture-in-Picture (без адресной строки и без рамки обычного браузера).
// Позволяет одновременно держать вынесенными и Таймер Ready, и Кальку в веб-версии без открытия окон браузера (window.open).
let sharedPipWin: Window | null = null;
let sharedPipRoot: HTMLDivElement | null = null;
const activeSlots = new Map<string, HTMLDivElement>();
const closeListeners = new Map<string, CloseListener>();

function copyStylesToWindow(targetWin: Window) {
  const targetHead = targetWin.document.head;
  if (!targetHead) return;

  try {
    const baseHref = window.location.href;
    if (baseHref && !baseHref.startsWith('about:')) {
      const baseEl = targetWin.document.createElement('base');
      baseEl.href = baseHref;
      targetHead.appendChild(baseEl);
    }
  } catch {
    // ignore
  }

  Array.from(document.styleSheets).forEach((sheet) => {
    try {
      if (sheet.href) {
        const link = targetWin.document.createElement('link');
        link.rel = 'stylesheet';
        link.href = sheet.href;
        targetHead.appendChild(link);
      } else if (sheet.cssRules) {
        const style = targetWin.document.createElement('style');
        const rules: string[] = [];
        Array.from(sheet.cssRules).forEach((rule) => {
          rules.push(rule.cssText);
        });
        style.textContent = rules.join('\n');
        targetHead.appendChild(style);
      }
    } catch {
      // ignore cross-origin stylesheet
    }
  });
}

function updateSharedPipTitle() {
  if (!sharedPipWin || sharedPipWin.closed) return;
  const hasTimer = activeSlots.has('ready-timer');
  const hasKalka = activeSlots.has('kalka');
  const hasCompetitors = activeSlots.has('competitors');
  if (hasCompetitors && !hasTimer && !hasKalka) {
    sharedPipWin.document.title = 'Условия конкурентов';
  } else if (hasTimer && hasKalka) {
    sharedPipWin.document.title = 'Таймер Ready и Калька';
  } else if (hasTimer) {
    sharedPipWin.document.title = 'Таймер Ready';
  } else if (hasKalka) {
    sharedPipWin.document.title = 'Калька';
  } else {
    sharedPipWin.document.title = 'Виджеты МТС MNP';
  }
}

export function resizeSharedPipToFit() {
  if (!sharedPipWin || sharedPipWin.closed || !sharedPipRoot) return;
  try {
    const rect = sharedPipRoot.getBoundingClientRect();
    const contentW = Math.max(84, Math.min(920, Math.ceil(rect.width) + 20));
    const contentH = Math.max(78, Math.min(820, Math.ceil(rect.height) + 20));
    const chromeW = Math.max(
      0,
      (sharedPipWin.outerWidth || contentW) - (sharedPipWin.innerWidth || contentW)
    );
    const chromeH = Math.max(
      28,
      (sharedPipWin.outerHeight || contentH) - (sharedPipWin.innerHeight || contentH)
    );
    sharedPipWin.resizeTo(Math.round(contentW + chromeW), Math.round(contentH + chromeH));
  } catch {
    // ignore
  }
}

function handleSharedPipClosed() {
  const listeners = Array.from(closeListeners.values());
  activeSlots.clear();
  closeListeners.clear();
  sharedPipRoot = null;
  sharedPipWin = null;
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore
    }
  });
}

export function isDocumentPipSupported(): boolean {
  if (typeof window === 'undefined') return false;
  // Внутри Electron не используем Document PiP:
  // - в обновлённом app.asar работают нативные безрамочные окна Windows
  // - в старой оболочке .exe вызов PiP открывает about:blank и вызывает системную ошибку Windows "Получите приложение, чтобы открыть эту ссылку about"
  const isElectron = Boolean(
    (window as unknown as { electronAPI?: { isElectron?: boolean } }).electronAPI?.isElectron
  );
  if (isElectron) return false;
  return 'documentPictureInPicture' in window;
}

/**
 * Открывает (или подключает к уже открытому) мини-окно Document Picture-in-Picture поверх всех программ
 * БЕЗ адресной строки и без элементов обычного окна браузера (только для веб-браузера).
 */
export async function acquireDetachedWidgetSlot(options: {
  slotId: string;
  initialWidth: number;
  initialHeight: number;
  onClosed?: CloseListener;
}): Promise<DetachedSlotHandle | null> {
  if (!isDocumentPipSupported()) return null;

  const pipApi = (window as unknown as { documentPictureInPicture?: DocumentPictureInPictureApi })
    .documentPictureInPicture;

  if (!pipApi) {
    return null;
  }

  // Если общее PiP-окно ещё не открыто или уже закрыто — создаём новое компактное окно поверх всех программ
  if (!sharedPipWin || sharedPipWin.closed || !sharedPipRoot) {
    try {
      const pipWin = await pipApi.requestWindow({
        width: Math.max(260, Math.round(options.initialWidth)),
        height: Math.max(82, Math.round(options.initialHeight)),
        disallowReturnToOpener: true,
      });

      const doc = pipWin.document;
      if (!doc.head) {
        const head = doc.createElement('head');
        doc.documentElement.insertBefore(head, doc.body || null);
      }
      if (!doc.body) {
        const body = doc.createElement('body');
        doc.documentElement.appendChild(body);
      }

      doc.head.innerHTML = '';
      doc.body.innerHTML = '';

      const metaCharset = doc.createElement('meta');
      metaCharset.setAttribute('charset', 'utf-8');
      doc.head.appendChild(metaCharset);

      copyStylesToWindow(pipWin);

      doc.documentElement.style.margin = '0';
      doc.documentElement.style.padding = '0';
      doc.documentElement.style.background = '#F4F5F7';
      doc.documentElement.style.overflow = 'hidden';

      doc.body.style.margin = '0';
      doc.body.style.padding = '8px';
      doc.body.style.background = '#F4F5F7';
      doc.body.style.boxSizing = 'border-box';
      doc.body.style.overflow = 'auto';
      doc.body.style.display = 'flex';
      doc.body.style.flexDirection = 'column';
      doc.body.style.alignItems = 'center';
      doc.body.style.justifyContent = 'flex-start';

      const rootEl = doc.createElement('div');
      rootEl.id = 'mts-pip-widgets-root';
      rootEl.style.display = 'flex';
      rootEl.style.flexDirection = 'column';
      rootEl.style.alignItems = 'center';
      rootEl.style.gap = '10px';
      rootEl.style.width = 'max-content';
      doc.body.appendChild(rootEl);

      sharedPipWin = pipWin;
      sharedPipRoot = rootEl;
      activeSlots.clear();
      closeListeners.clear();

      pipWin.addEventListener('pagehide', handleSharedPipClosed);
    } catch {
      return null;
    }
  }

  let slotContainer = activeSlots.get(options.slotId);
  if (!slotContainer && sharedPipWin && sharedPipRoot) {
    slotContainer = sharedPipWin.document.createElement('div');
    slotContainer.dataset.widgetSlot = options.slotId;
    slotContainer.style.display = 'flex';
    slotContainer.style.justifyContent = 'center';
    sharedPipRoot.appendChild(slotContainer);
    activeSlots.set(options.slotId, slotContainer);
  }

  if (options.onClosed) {
    closeListeners.set(options.slotId, options.onClosed);
  }

  updateSharedPipTitle();

  try {
    sharedPipWin?.focus();
  } catch {
    // ignore
  }

  requestAnimationFrame(() => resizeSharedPipToFit());

  if (!sharedPipWin || !slotContainer) return null;

  return {
    win: sharedPipWin,
    container: slotContainer,
    slotId: options.slotId,
  };
}

export function releaseDetachedWidgetSlot(slotId: string) {
  const slotEl = activeSlots.get(slotId);
  if (slotEl && slotEl.parentNode) {
    try {
      slotEl.parentNode.removeChild(slotEl);
    } catch {
      // ignore
    }
  }
  activeSlots.delete(slotId);
  closeListeners.delete(slotId);

  if (activeSlots.size === 0) {
    if (sharedPipWin && !sharedPipWin.closed) {
      try {
        sharedPipWin.removeEventListener('pagehide', handleSharedPipClosed);
        sharedPipWin.close();
      } catch {
        // ignore
      }
    }
    sharedPipWin = null;
    sharedPipRoot = null;
  } else {
    updateSharedPipTitle();
    requestAnimationFrame(() => resizeSharedPipToFit());
  }
}
