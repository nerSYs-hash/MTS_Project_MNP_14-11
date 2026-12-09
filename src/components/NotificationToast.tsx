import React, { useState, useEffect } from 'react';
import { X, ArrowRight, Copy, Check } from 'lucide-react';
import { PushNotificationPosition } from '../types';
import { writeMtsTokenToClipboard } from '../utils/cardSharing';
import { ENABLE_TM_MODULE } from '../config/featureFlags';

export type ToastKind =
  | 'call_reminder'
  | 'lead_shared'
  | 'lead_returned'
  | 'competitors_sync'
  | 'tm_scripts_sync'
  | 'kpi_sync'
  | 'info'
  | 'share_result_ready'
  | 'share_receipt_credited'
  | 'share_imported'
  | 'share_package_prompt';

export interface ToastItem {
  id: string;
  kind?: ToastKind;
  title: string;
  phone: string;
  subtitle?: string;
  badgeText?: string;
  attempt?: number;
  maxAttempts?: number;
  region?: string;
  leadId?: string;
  receiptToken?: string;
  actionLabel?: string;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  onAcceptPackage?: () => void;
  autoDismissMs?: number;
  position?: PushNotificationPosition;
  timestamp: number;
}

interface ToastWithAnimation extends ToastItem {
  isEntering: boolean;
  isExiting: boolean;
  copied?: boolean;
  position: PushNotificationPosition;
}

interface NotificationToastContainerProps {
  position?: PushNotificationPosition;
  enabled?: boolean;
}

export interface NotificationHistoryEntry {
  id: string;
  kind: NonNullable<ToastItem['kind']>;
  title: string;
  phone: string;
  subtitle?: string;
  badgeText?: string;
  timestamp: number;
  read: boolean;
}

const STORAGE_NOTIFICATION_HISTORY_KEY = 'mts_notification_history_v1';

export function loadNotificationHistory(): NotificationHistoryEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_NOTIFICATION_HISTORY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return ENABLE_TM_MODULE
          ? parsed
          : parsed.filter((item) => item?.kind !== 'tm_scripts_sync');
      }
    }
  } catch {
    // ignore
  }
  return [];
}

function saveNotificationHistory(list: NotificationHistoryEntry[]) {
  try {
    localStorage.setItem(STORAGE_NOTIFICATION_HISTORY_KEY, JSON.stringify(list.slice(0, 60)));
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('mts-notification-history-updated'));
    }, 0);
  } catch {
    // ignore
  }
}

export type NotificationCategory = 'call' | 'sync' | 'contact';

export function getNotificationCategoryMeta(params: {
  kind?: ToastItem['kind'];
  badgeText?: string;
  phone?: string;
}): {
  category: NotificationCategory;
  badgeClass: string;
  defaultBadge: string;
} {
  const badgeUpper = (params.badgeText || '').trim().toUpperCase();
  const phoneLower = (params.phone || '').trim().toLowerCase();
  const kind = params.kind || 'call_reminder';

  const isErrorLike =
    badgeUpper.includes('ОШИБК') ||
    badgeUpper.includes('ОТКАЗ') ||
    badgeUpper.includes('ВОЗВРАТ');

  const isSyncBadge =
    badgeUpper.includes('СИНХРОН') ||
    badgeUpper.includes('КПЭ') ||
    badgeUpper.includes('СКРИПТ') ||
    badgeUpper.includes('КОНКУРЕНТ') ||
    badgeUpper.includes('НОРМА') ||
    badgeUpper.includes('DEV') ||
    badgeUpper === 'ВС' ||
    badgeUpper === 'РГ' ||
    badgeUpper === 'ЭКСПЕРТ' ||
    badgeUpper === 'РУКОВОДИТЕЛЬ ГРУППЫ' ||
    badgeUpper === 'ВЕДУЩИЙ СПЕЦИАЛИСТ' ||
    badgeUpper === 'ОПЕРАТОР';

  const isContactBadge =
    badgeUpper.includes('СОХРАНЕН') ||
    badgeUpper.includes('ПРИНЯТ') ||
    badgeUpper.includes('ОТПРАВЛЕН') ||
    badgeUpper.includes('СКОПИРОВАН') ||
    badgeUpper.includes('РЕЗУЛЬТАТ') ||
    badgeUpper.includes('ВХОДЯЩ');

  // Строгая классификация: сетевые/синхронизационные события никогда не попадают в «Звонки»
  if (
    kind === 'competitors_sync' ||
    kind === 'tm_scripts_sync' ||
    kind === 'kpi_sync' ||
    kind === 'info' ||
    kind === 'share_imported' ||
    isSyncBadge ||
    phoneLower.includes('конкурент') ||
    phoneLower.includes('кпэ') ||
    phoneLower.includes('скрипт') ||
    phoneLower.includes('база ')
  ) {
    return {
      category: 'sync',
      badgeClass: isErrorLike ? 'bg-[#FCE8EA] text-[#E30613]' : 'bg-[#EEF5FF] text-[#0077FF]',
      defaultBadge: 'Синхронизация',
    };
  }

  if (
    kind === 'lead_shared' ||
    kind === 'lead_returned' ||
    kind === 'share_receipt_credited' ||
    kind === 'share_result_ready' ||
    kind === 'share_package_prompt' ||
    isContactBadge
  ) {
    return {
      category: 'contact',
      badgeClass: isErrorLike ? 'bg-[#FCE8EA] text-[#E30613]' : 'bg-[#E6F6EC] text-[#118D57]',
      defaultBadge: 'Принято',
    };
  }

  if (
    badgeUpper === 'ЗВОНОК' ||
    badgeUpper.startsWith('ПОПЫТКА') ||
    kind === 'call_reminder'
  ) {
    return {
      category: 'call',
      badgeClass: 'bg-[#FCE8EA] text-[#E30613]',
      defaultBadge: 'Звонок',
    };
  }

  return {
    category: 'sync',
    badgeClass: isErrorLike ? 'bg-[#FCE8EA] text-[#E30613]' : 'bg-[#EEF5FF] text-[#0077FF]',
    defaultBadge: 'Событие',
  };
}

export function appendToNotificationHistory(item: ToastItem) {
  const prev = loadNotificationHistory();
  const nowTs = item.timestamp || Date.now();
  const nextKind = item.kind || 'call_reminder';
  const entry: NotificationHistoryEntry = {
    id: item.id || `notif_${nowTs}_${Math.random().toString(36).slice(2, 6)}`,
    kind: nextKind,
    title: item.title || '',
    phone: item.phone || '',
    subtitle: item.subtitle,
    badgeText: item.badgeText,
    timestamp: nowTs,
    read: false,
  };

  // Дедупликация повторяющихся событий того же типа/категории/источника в пределах 2 минут
  const DEDUPE_WINDOW_MS = 2 * 60 * 1000;
  const normBadge = (entry.badgeText || '').trim().toLowerCase();
  const normSource = (entry.phone || '').trim().toLowerCase();

  const dupIdx = prev.findIndex((existing) => {
    if (existing.id === entry.id) return true;
    const withinWindow = Math.abs(nowTs - (existing.timestamp || 0)) <= DEDUPE_WINDOW_MS;
    if (!withinWindow) return false;
    return (
      existing.kind === entry.kind &&
      (existing.badgeText || '').trim().toLowerCase() === normBadge &&
      (existing.phone || '').trim().toLowerCase() === normSource
    );
  });

  if (dupIdx !== -1) {
    const rest = prev.filter((_, idx) => idx !== dupIdx);
    saveNotificationHistory([entry, ...rest]);
    return;
  }

  saveNotificationHistory([entry, ...prev]);
}

export function markAllNotificationsAsRead() {
  const prev = loadNotificationHistory();
  if (!prev.some((x) => !x.read)) return;
  saveNotificationHistory(prev.map((x) => ({ ...x, read: true })));
}

export function clearNotificationHistory() {
  saveNotificationHistory([]);
}

export const NotificationToastContainer: React.FC<NotificationToastContainerProps> = ({
  position = 'top-right',
  enabled = true,
}) => {
  const [toasts, setToasts] = useState<ToastWithAnimation[]>([]);
  const [activePosition, setActivePosition] = useState<PushNotificationPosition>(position);

  // Синхронизация с входящим пропсом position
  useEffect(() => {
    if (position) {
      setActivePosition(position);
    }
  }, [position]);

  // Слушатель событий изменения активной позиции из настроек
  useEffect(() => {
    const handleSetPosition = (e: Event) => {
      const custom = e as CustomEvent<{ position?: PushNotificationPosition }>;
      if (custom.detail?.position) {
        setActivePosition(custom.detail.position);
      }
    };

    window.addEventListener('mts-set-push-position', handleSetPosition);
    return () => window.removeEventListener('mts-set-push-position', handleSetPosition);
  }, []);

  // Плавное закрытие уведомления (уезжает за край экрана)
  const dismissToast = (id: string, callback?: () => void) => {
    setToasts((prev) =>
      prev.map((t) => (t.id === id ? { ...t, isExiting: true } : t))
    );
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
      if (callback) callback();
    }, 240);
  };

  // Слушатель появления новых тостов
  useEffect(() => {
    const handleToast = (e: Event) => {
      const customEvent = e as CustomEvent<ToastItem>;
      if (!customEvent.detail) return;
      const detail = customEvent.detail;
      if (!ENABLE_TM_MODULE && detail.kind === 'tm_scripts_sync') {
        return;
      }
      const isCallReminder = !detail.kind || detail.kind === 'call_reminder';

      const newId = detail.id || String(Date.now() + Math.random());
      appendToNotificationHistory({ ...detail, id: newId });

      if (isCallReminder && !enabled) return;

      const targetPos: PushNotificationPosition =
        detail.position || activePosition || position || 'top-right';

      setActivePosition(targetPos);

      const newToast: ToastWithAnimation = {
        ...detail,
        id: newId,
        kind: detail.kind || 'call_reminder',
        phone: detail.phone || '+7 (916) 123-45-67',
        attempt: detail.attempt || 1,
        maxAttempts: detail.maxAttempts || 3,
        region: detail.region || 'г. Москва и Московская область',
        position: targetPos,
        isEntering: true,
        isExiting: false,
        copied: false,
      };

      setToasts((prev) => [newToast, ...prev.slice(0, 2)]);

      // Снимаем класс начальной анимации появления через 30мс для запуска CSS transition
      requestAnimationFrame(() => {
        setTimeout(() => {
          setToasts((prev) =>
            prev.map((t) => (t.id === newId ? { ...t, isEntering: false } : t))
          );
        }, 30);
      });

      // Автоматическое скрытие по таймеру
      const timeoutMs =
        detail.autoDismissMs ??
        (detail.kind === 'share_result_ready' || detail.kind === 'share_package_prompt' || detail.onSecondaryAction
          ? 14000
          : detail.kind === 'competitors_sync' || detail.kind === 'tm_scripts_sync' || detail.kind === 'kpi_sync'
          ? 8500
          : detail.kind === 'share_receipt_credited' || detail.kind === 'share_imported' || detail.kind === 'info'
          ? 6500
          : 10000);

      setTimeout(() => {
        dismissToast(newId);
      }, timeoutMs);
    };

    window.addEventListener('mts-inapp-toast', handleToast);
    return () => window.removeEventListener('mts-inapp-toast', handleToast);
  }, [enabled, activePosition, position]);

  // Переход к карточке абонента с плавным уездом пуша за край
  const handleGoToCard = (toast: ToastWithAnimation) => {
    dismissToast(toast.id, () => {
      window.dispatchEvent(
        new CustomEvent('mts-focus-lead', {
          detail: { leadId: toast.leadId, phone: toast.phone },
        })
      );
    });
  };

  // Контекстный переход на целевой экран (Конкуренты, Статистика и КПЭ)
  const handleOpenTargetScreen = (toast: ToastWithAnimation, eventName: string) => {
    dismissToast(toast.id, () => {
      window.dispatchEvent(new CustomEvent(eventName));
    });
  };

  // Копирование обратной ссылки результата и автоматическое скрытие пуша
  const handleCopyResult = async (toast: ToastWithAnimation) => {
    if (!toast.receiptToken) return;
    await writeMtsTokenToClipboard(toast.receiptToken);
    setToasts((prev) =>
      prev.map((t) => (t.id === toast.id ? { ...t, copied: true } : t))
    );
    setTimeout(() => {
      dismissToast(toast.id);
    }, 650);
  };

  // Принятие пакета карточек из пуша и мгновенное скрытие
  const handleAcceptPackage = (toast: ToastWithAnimation) => {
    if (toast.onAcceptPackage) {
      toast.onAcceptPackage();
    }
    dismissToast(toast.id);
  };

  // Дополнительное действие (Б.1: возврат зависшего номера в свою очередь / Б.3: возврат неотработанного номера коллеге)
  const handleRunSecondaryAction = (toast: ToastWithAnimation) => {
    if (toast.onSecondaryAction) {
      toast.onSecondaryAction();
    }
    dismissToast(toast.id);
  };

  if (toasts.length === 0) return null;

  // Абсолютно точное позиционирование контейнера на экране
  const getContainerStyle = (pos: PushNotificationPosition): React.CSSProperties => {
    switch (pos) {
      case 'top-left':
        return {
          top: '20px',
          left: '20px',
          right: 'auto',
          bottom: 'auto',
          transform: 'none',
          alignItems: 'flex-start',
        };
      case 'top-center':
        return {
          top: '20px',
          left: '50%',
          right: 'auto',
          bottom: 'auto',
          transform: 'translateX(-50%)',
          alignItems: 'center',
        };
      case 'bottom-right':
        return {
          bottom: '20px',
          right: '20px',
          top: 'auto',
          left: 'auto',
          transform: 'none',
          alignItems: 'flex-end',
          flexDirection: 'column-reverse',
        };
      case 'center-right':
        return {
          top: '50%',
          right: '20px',
          bottom: 'auto',
          left: 'auto',
          transform: 'translateY(-50%)',
          alignItems: 'flex-end',
        };
      case 'top-right':
      default:
        return {
          top: '20px',
          right: '20px',
          bottom: 'auto',
          left: 'auto',
          transform: 'none',
          alignItems: 'flex-end',
        };
    }
  };

  // Определение стилей анимации появления и уезда в зависимости от расположения
  const getToastStyle = (toast: ToastWithAnimation): React.CSSProperties => {
    const pos = toast.position || activePosition;
    const transition =
      'transform 0.28s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.28s cubic-bezier(0.16, 1, 0.3, 1)';

    if (toast.isExiting) {
      if (pos === 'top-left') {
        return {
          transform: 'translateX(-120%) scale(0.95)',
          opacity: 0,
          transition,
          pointerEvents: 'none',
        };
      }
      if (pos === 'top-center') {
        return {
          transform: 'translateY(-120%) scale(0.95)',
          opacity: 0,
          transition,
          pointerEvents: 'none',
        };
      }
      return {
        transform: 'translateX(120%) scale(0.95)',
        opacity: 0,
        transition,
        pointerEvents: 'none',
      };
    }

    if (toast.isEntering) {
      switch (pos) {
        case 'top-left':
          return { transform: 'translateX(-70px) scale(0.96)', opacity: 0, transition };
        case 'top-center':
          return { transform: 'translateY(-60px) scale(0.96)', opacity: 0, transition };
        case 'bottom-right':
          return { transform: 'translateY(60px) scale(0.96)', opacity: 0, transition };
        case 'center-right':
          return { transform: 'translateX(70px) scale(0.96)', opacity: 0, transition };
        case 'top-right':
        default:
          return { transform: 'translateX(70px) scale(0.96)', opacity: 0, transition };
      }
    }

    return { transform: 'translate(0, 0) scale(1)', opacity: 1, transition };
  };

  return (
    <div
      style={getContainerStyle(activePosition)}
      className="fixed z-[9999] flex flex-col gap-2.5 max-w-[390px] w-full pointer-events-none transition-all duration-300"
    >
      {toasts.map((toast) => {
        const isCallReminder = !toast.kind || toast.kind === 'call_reminder';
        const catMeta = getNotificationCategoryMeta({
          kind: toast.kind,
          badgeText: toast.badgeText,
          phone: toast.phone,
        });
        const timeStr = new Date(toast.timestamp || Date.now()).toLocaleTimeString('ru-RU', {
          hour: '2-digit',
          minute: '2-digit',
        });

        const badgeLabel =
          toast.badgeText ||
          (isCallReminder
            ? `Попытка ${toast.attempt || 1}/${toast.maxAttempts || 3}`
            : catMeta.defaultBadge);

        const mainTitle = isCallReminder ? toast.phone : toast.title || toast.phone;
        const sourceLabel = !isCallReminder && toast.title && toast.phone && toast.title !== toast.phone
          ? toast.phone
          : '';
        const subtitleText =
          toast.subtitle ||
          (isCallReminder ? toast.region || 'г. Москва и Московская область' : '');

        const isCardAction =
          toast.kind === 'call_reminder' ||
          toast.kind === 'lead_shared' ||
          toast.kind === 'lead_returned';
        const openScreenEventName =
          toast.kind === 'competitors_sync'
            ? 'mts-open-competitors-panel'
            : ENABLE_TM_MODULE && toast.kind === 'tm_scripts_sync'
            ? 'mts-open-tm-workspace'
            : toast.kind === 'kpi_sync'
            ? 'mts-open-book-workspace'
            : null;

        const hasActionButtons =
          isCardAction ||
          Boolean(openScreenEventName) ||
          Boolean(toast.onSecondaryAction && toast.secondaryActionLabel) ||
          Boolean(toast.kind === 'share_result_ready' && toast.receiptToken) ||
          Boolean(toast.kind === 'share_package_prompt' && toast.onAcceptPackage);

        return (
          <div
            key={toast.id}
            style={getToastStyle(toast)}
            className="pointer-events-auto bg-white rounded-2xl shadow-2xl border border-[#EBECEF] p-3.5 text-[#1D2023] relative overflow-hidden font-mts-compact"
            role="alert"
          >
            {/* 1-я строка: Плашка категории + источник/время + крестик */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider shrink-0 ${catMeta.badgeClass}`}
                >
                  {badgeLabel}
                </span>
                <span className="text-[11px] font-medium text-[#8C95A0] tabular-nums truncate">
                  {sourceLabel ? `${sourceLabel} · ${timeStr}` : timeStr}
                </span>
              </div>

              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className="text-[#8C95A0] hover:text-[#1D2023] w-6 h-6 rounded-full hover:bg-[#F4F5F7] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                title="Закрыть уведомление"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* 2-я строка: Крупный читаемый заголовок и лаконичный подзаголовок */}
            <div className="mt-2">
              <div className="text-[14px] font-bold text-[#1D2023] leading-snug break-words">
                {mainTitle}
              </div>
              {subtitleText && (
                <div className="mt-0.5 text-xs font-medium text-[#626C77] leading-snug line-clamp-2">
                  {subtitleText}
                </div>
              )}
            </div>

            {/* 3-я строка (опционально): Кнопки действий */}
            {hasActionButtons && (
              <div className="mt-2.5 flex items-center justify-end gap-1.5 flex-wrap">
                {toast.onSecondaryAction && toast.secondaryActionLabel && (
                  <button
                    type="button"
                    onClick={() => handleRunSecondaryAction(toast)}
                    className="h-8 px-3 rounded-xl bg-[#F4F5F7] hover:bg-[#EAECEF] text-[#1D2023] text-xs font-bold transition-colors cursor-pointer active:scale-[0.98] whitespace-nowrap"
                  >
                    {toast.secondaryActionLabel}
                  </button>
                )}

                {toast.kind === 'share_result_ready' && toast.receiptToken && (
                  <button
                    type="button"
                    onClick={() => handleCopyResult(toast)}
                    className="h-8 px-3 rounded-xl bg-[#F4F5F7] hover:bg-[#EAECEF] text-[#1D2023] text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer active:scale-[0.98] whitespace-nowrap"
                  >
                    {toast.copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#118D57] shrink-0" />
                        <span>Скопировано</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[#626C77] shrink-0" />
                        <span>{toast.actionLabel || 'Скопировать результат'}</span>
                      </>
                    )}
                  </button>
                )}

                {toast.kind === 'share_package_prompt' && toast.onAcceptPackage && (
                  <button
                    type="button"
                    onClick={() => handleAcceptPackage(toast)}
                    className="h-8 px-3 rounded-xl bg-[#F4F5F7] hover:bg-[#EAECEF] text-[#1D2023] text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer active:scale-[0.98] whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5 text-[#118D57] shrink-0" />
                    <span>Принять в очередь</span>
                  </button>
                )}

                {isCardAction && (
                  <button
                    type="button"
                    onClick={() => handleGoToCard(toast)}
                    className="h-8 px-3.5 rounded-full bg-[#F5F6F8] hover:bg-[#EAECEF] text-[#1D2023] text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer active:scale-[0.98] shrink-0"
                  >
                    <span>К карточке</span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#00B956] shrink-0" />
                  </button>
                )}

                {openScreenEventName && (
                  <button
                    type="button"
                    onClick={() => handleOpenTargetScreen(toast, openScreenEventName)}
                    className="h-8 px-3.5 rounded-full bg-[#F5F6F8] hover:bg-[#EAECEF] text-[#1D2023] text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer active:scale-[0.98] shrink-0"
                  >
                    <span>Открыть</span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#0077FF] shrink-0" />
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
