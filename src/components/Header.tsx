import React, { useState, useRef, useEffect } from 'react';
import {
  Volume2,
  VolumeX,
  Settings,
  Maximize2,
  Minimize2,
  Wrench,
  BookOpen,
  User,
  LogIn,
  LogOut,
  Bell,
  Trash2,
  X,
  Shield,
} from 'lucide-react';
import { TimerSettings } from '../types';
import { ENABLE_TM_MODULE } from '../config/featureFlags';
import { SupervisorAccount } from './SupervisorAccessModal';
import {
  OrgAccountRecord,
  UrmUserRole,
  formatPersonFullName,
  getProfileSupervisorCaption,
  getRoleDisplayLabel,
  loadOrgAccountsFromStorage,
  resolveAccountRole,
  isSupervisorRole,
} from '../utils/urmStatSync';
import {
  NotificationHistoryEntry,
  getNotificationCategoryMeta,
  loadNotificationHistory,
  markAllNotificationsAsRead,
  clearNotificationHistory,
} from './NotificationToast';

interface HeaderProps {
  localTimeStr: string;
  moscowTimeStr: string;
  currentDateStr: string;
  settings: TimerSettings;
  onToggleSound: () => void;
  onOpenSettings: () => void;
  onOpenReport: () => void;
  onOpenChangelog?: () => void;
  onOpenGuide?: () => void;
  activeTimersCount: number;
  isStandbyMode?: boolean;
  onToggleStandby?: () => void;
  isDevMode?: boolean;
  isPageFlipped?: boolean;
  clockGlowCycle?: number;
  onTogglePageFlip?: () => void;
  activeAccount?: SupervisorAccount | null;
  isSupervisorReader?: boolean;
  currentRole?: UrmUserRole;
  onOpenAccountModal?: () => void;
  onLogoutAccount?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  localTimeStr,
  moscowTimeStr,
  currentDateStr,
  settings,
  onToggleSound,
  onOpenSettings,
  onOpenChangelog,
  onOpenGuide,
  isStandbyMode = false,
  onToggleStandby,
  isDevMode: _isDevMode = false,
  isPageFlipped = false,
  clockGlowCycle = 0,
  onTogglePageFlip,
  activeAccount = null,
  isSupervisorReader: isSupervisorReaderProp,
  currentRole: currentRoleProp,
  onOpenAccountModal,
  onLogoutAccount,
}) => {
  // Состояние режима MNP ⇄ TM (Телемаркетинг) и фаз анимации логотипа
  const [activeBrandMode, setActiveBrandMode] = useState<'mnp' | 'tm'>('mnp');
  const [isRampageActive, setIsRampageActive] = useState(false);
  const [showTmRush, setShowTmRush] = useState(false);
  const [isResurrecting, setIsResurrecting] = useState(false);

  // Выпадающее меню «Аккаунт» и панель «Уведомления»
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [notificationFilter, setNotificationFilter] = useState<'all' | 'calls' | 'network'>('all');
  const [notificationsHistory, setNotificationsHistory] = useState<NotificationHistoryEntry[]>(() =>
    loadNotificationHistory()
  );
  const [orgAccounts, setOrgAccounts] = useState<OrgAccountRecord[]>(() =>
    loadOrgAccountsFromStorage()
  );
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const notificationsMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const syncHistory = () => {
      setNotificationsHistory(loadNotificationHistory());
    };
    const syncOrgAccounts = () => {
      setOrgAccounts(loadOrgAccountsFromStorage());
    };
    window.addEventListener('mts-notification-history-updated', syncHistory);
    window.addEventListener('mts-org-config-updated', syncOrgAccounts);
    window.addEventListener('mts-urm-sync-config-changed', syncOrgAccounts);
    window.addEventListener('storage', syncHistory);
    window.addEventListener('storage', syncOrgAccounts);
    return () => {
      window.removeEventListener('mts-notification-history-updated', syncHistory);
      window.removeEventListener('mts-org-config-updated', syncOrgAccounts);
      window.removeEventListener('mts-urm-sync-config-changed', syncOrgAccounts);
      window.removeEventListener('storage', syncHistory);
      window.removeEventListener('storage', syncOrgAccounts);
    };
  }, []);

  useEffect(() => {
    if (!isAccountMenuOpen && !isNotificationsOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        isAccountMenuOpen &&
        accountMenuRef.current &&
        !accountMenuRef.current.contains(e.target as Node)
      ) {
        setIsAccountMenuOpen(false);
      }
      if (
        isNotificationsOpen &&
        notificationsMenuRef.current &&
        !notificationsMenuRef.current.contains(e.target as Node)
      ) {
        setIsNotificationsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isAccountMenuOpen, isNotificationsOpen]);

  const hasUnreadNotifications = notificationsHistory.some((item) => !item.read);

  const handleToggleNotifications = () => {
    setIsNotificationsOpen((prev) => {
      const next = !prev;
      if (next) {
        setIsAccountMenuOpen(false);
        markAllNotificationsAsRead();
      }
      return next;
    });
  };

  useEffect(() => {
    if (!ENABLE_TM_MODULE) {
      if (activeBrandMode !== 'mnp') {
        setActiveBrandMode('mnp');
      }
      return;
    }
    if (isRampageActive || isResurrecting) return;
    if (isPageFlipped && activeBrandMode === 'mnp') {
      triggerMnpToTmAnimation();
    } else if (!isPageFlipped && activeBrandMode === 'tm') {
      triggerTmToMnpAnimation();
    }
  }, [isPageFlipped]);

  const triggerMnpToTmAnimation = () => {
    if (!ENABLE_TM_MODULE) return;
    if (isRampageActive || isResurrecting) return;
    setIsRampageActive(true);
    setShowTmRush(false);

    setTimeout(() => {
      setActiveBrandMode('tm');
      setShowTmRush(true);
    }, 2650);

    setTimeout(() => {
      setIsRampageActive(false);
    }, 3250);

    setTimeout(() => {
      setShowTmRush(false);
    }, 3600);
  };

  const triggerTmToMnpAnimation = () => {
    if (!ENABLE_TM_MODULE) return;
    if (isRampageActive || isResurrecting) return;
    setIsResurrecting(true);
    setShowTmRush(false);

    setTimeout(() => {
      setActiveBrandMode('mnp');
    }, 220);

    setTimeout(() => {
      setIsResurrecting(false);
    }, 2350);
  };

  const handleToggleBrandMode = () => {
    if (!ENABLE_TM_MODULE) return;
    if (isRampageActive || isResurrecting) return;
    onTogglePageFlip?.();
    if (!isPageFlipped && activeBrandMode === 'mnp') {
      triggerMnpToTmAnimation();
    } else if (isPageFlipped || activeBrandMode === 'tm') {
      triggerTmToMnpAnimation();
    } else {
      triggerMnpToTmAnimation();
    }
  };

  const handleClockFlipClick = () => {
    if (!ENABLE_TM_MODULE) return;
    onTogglePageFlip?.();
    if (!isRampageActive && !isResurrecting) {
      if (!isPageFlipped && activeBrandMode === 'mnp') {
        triggerMnpToTmAnimation();
      } else {
        triggerTmToMnpAnimation();
      }
    }
  };

  return (
    <header className="bg-white border-b border-[#F1F3F5] fixed top-0 inset-x-0 z-40 shadow-sm transition-all duration-300">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-18 flex items-center justify-between gap-4 relative">
        {/* Левая часть: Фирменный квадратный логотип МТС и строгое название MNP */}
        <div className="flex items-center gap-3 shrink-0 z-10">
          <div
            onClick={ENABLE_TM_MODULE ? handleToggleBrandMode : undefined}
            role={ENABLE_TM_MODULE ? 'button' : undefined}
            tabIndex={ENABLE_TM_MODULE ? 0 : undefined}
            onKeyDown={
              ENABLE_TM_MODULE
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleToggleBrandMode();
                    }
                  }
                : undefined
            }
            className={`w-10 h-10 rounded-none bg-[#E30613] p-1.5 grid grid-cols-2 grid-rows-2 text-white select-none shrink-0 shadow-sm relative z-20 ${
              ENABLE_TM_MODULE
                ? 'cursor-pointer hover:brightness-105 active:scale-95 transition-transform'
                : ''
            } ${
              isRampageActive ? 'animate-mts-cube-pixar pointer-events-none' : ''
            }`}
            title={
              ENABLE_TM_MODULE
                ? activeBrandMode === 'mnp'
                  ? 'МТС: Нажмите для перехода в Телемаркетинг'
                  : 'МТС: Нажмите для возврата в MNP'
                : 'МТС MNP'
            }
          >
            <span className="text-[10px] font-normal leading-none self-start justify-self-start font-mts-extended">М</span>
            <span className="text-[10px] font-normal leading-none self-start justify-self-end font-mts-extended">Т</span>
            <span />
            <span className="text-[10px] font-normal leading-none self-end justify-self-end font-mts-extended">С</span>
          </div>

          {/* Текстовая зона логотипа */}
          <div className="relative flex items-center min-w-[78px] h-9 select-none overflow-visible">
            <>
                {/* Небесный золотой луч и искры при ангельском возвращении MNP */}
                {isResurrecting && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-x-4 -top-6 -bottom-3 z-0 flex items-center justify-center overflow-visible"
                  >
                    <div
                      className="w-24 h-16 rounded-full animate-mts-holy-light"
                      style={{
                        background:
                          'radial-gradient(ellipse at 50% 25%, rgba(255, 223, 102, 0.72) 0%, rgba(255, 238, 170, 0.38) 48%, rgba(255, 255, 255, 0) 78%)',
                        filter: 'blur(3px)',
                      }}
                    />
                    {[
                      { left: '-4px', top: '-4px', delay: '0.05s' },
                      { left: '26px', top: '-10px', delay: '0.22s' },
                      { left: '58px', top: '-5px', delay: '0.38s' },
                      { left: '14px', top: '24px', delay: '0.16s' },
                      { left: '48px', top: '22px', delay: '0.31s' },
                    ].map((sp, idx) => (
                      <svg
                        key={`sparkle-${idx}`}
                        viewBox="0 0 16 16"
                        style={{ left: sp.left, top: sp.top, animationDelay: sp.delay }}
                        className="w-3 h-3 absolute text-amber-400 animate-mts-sparkle drop-shadow-[0_0_4px_rgba(255,215,0,0.9)]"
                      >
                        <path
                          d="M8 0L9.8 6.2L16 8L9.8 9.8L8 16L6.2 9.8L0 8L6.2 6.2L8 0Z"
                          fill="currentColor"
                        />
                      </svg>
                    ))}
                  </div>
                )}

                {activeBrandMode === 'mnp' && (
                  <div className="relative z-10 inline-flex items-baseline tracking-wide uppercase font-mts-extended text-xl sm:text-2xl font-black text-[#1D2023]">
                    {(['M', 'N', 'P'] as const).map((letter, idx) => {
                      const rampageClass =
                        idx === 0
                          ? 'animate-mts-letter-m-fall'
                          : idx === 1
                          ? 'animate-mts-letter-n-squash'
                          : 'animate-mts-letter-p-launch';

                      return (
                        <span
                          key={letter}
                          style={
                            isResurrecting
                              ? { animationDelay: `${idx * 0.11}s` }
                              : undefined
                          }
                          className={`relative inline-block ${
                            isRampageActive
                              ? rampageClass
                              : isResurrecting
                              ? 'animate-mts-angel-descend'
                              : ''
                          }`}
                        >
                          {/* Золотой парящий нимб и белые махающие крылышки у каждой буквы при возвращении MNP */}
                          {isResurrecting && (
                            <>
                              {/* Золотой нимб над буквой */}
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute -top-2.5 left-1/2 -translate-x-1/2 w-4 h-1.5 rounded-full border-[1.5px] border-amber-400 shadow-[0_0_8px_rgba(255,215,0,0.95)] animate-mts-halo"
                              />
                              {/* Левое белое крылышко */}
                              <svg
                                aria-hidden="true"
                                viewBox="0 0 20 16"
                                className="pointer-events-none absolute -left-3.5 top-0.5 w-3.5 h-3 animate-mts-wing-left drop-shadow-[0_1px_4px_rgba(255,215,0,0.75)]"
                              >
                                <path
                                  d="M19 11C13 12 6 10 2 5C1 3.5 1.5 2 3.5 2.5C7 3.5 11 2 14 4C11 4.5 8 5.5 6 7C10 7 14 7.5 18 9.5Z"
                                  fill="#FFFFFF"
                                  stroke="#F59E0B"
                                  strokeWidth="0.8"
                                />
                              </svg>
                              {/* Правое белое крылышко */}
                              <svg
                                aria-hidden="true"
                                viewBox="0 0 20 16"
                                className="pointer-events-none absolute -right-3.5 top-0.5 w-3.5 h-3 animate-mts-wing-right drop-shadow-[0_1px_4px_rgba(255,215,0,0.75)]"
                              >
                                <path
                                  d="M1 11C7 12 14 10 18 5C19 3.5 18.5 2 16.5 2.5C13 3.5 9 2 6 4C9 4.5 12 5.5 14 7C10 7 6 7.5 2 9.5Z"
                                  fill="#FFFFFF"
                                  stroke="#F59E0B"
                                  strokeWidth="0.8"
                                />
                              </svg>
                            </>
                          )}
                          {letter}
                        </span>
                      );
                    })}
                  </div>
                )}

                {activeBrandMode === 'tm' && (
                  <div className="relative inline-flex items-center overflow-visible">
                    {/* Клубы пыли за буквами ТМ при резком влёте и торможении на скорости */}
                    {showTmRush && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -left-3 bottom-0.5 flex items-center z-0 overflow-visible"
                      >
                        {[
                          { left: '-2px', bottom: '1px', size: 12, delay: '0.04s' },
                          { left: '-10px', bottom: '4px', size: 16, delay: '0.11s' },
                          { left: '-18px', bottom: '0px', size: 14, delay: '0.18s' },
                          { left: '-26px', bottom: '5px', size: 19, delay: '0.24s' },
                          { left: '4px', bottom: '0px', size: 11, delay: '0.29s' },
                        ].map((puff, idx) => (
                          <span
                            key={`tm-dust-${idx}`}
                            style={{
                              left: puff.left,
                              bottom: puff.bottom,
                              width: `${puff.size}px`,
                              height: `${puff.size}px`,
                              animationDelay: puff.delay,
                              background:
                                'radial-gradient(circle, rgba(148, 163, 184, 0.72) 0%, rgba(203, 213, 225, 0.42) 55%, rgba(241, 245, 249, 0) 80%)',
                            }}
                            className="absolute rounded-full blur-[1px] animate-mts-dust-puff"
                          />
                        ))}
                      </div>
                    )}
                    <span
                      className={`relative z-10 text-xl sm:text-2xl font-black text-[#1D2023] tracking-wide uppercase font-mts-extended inline-block ${
                        showTmRush ? 'animate-mts-tm-rush' : ''
                      }`}
                    >
                      ТМ
                    </span>
                  </div>
                )}
            </>
          </div>
        </div>

        {/* Центр: Часы ПК и МСК без серого фона */}
        <div className="hidden md:flex absolute left-1/2 -translate-x-1/2 items-center justify-center pointer-events-none z-10">
          <div className="relative flex items-center justify-center pointer-events-auto">
            {ENABLE_TM_MODULE && (
              <div
                key={clockGlowCycle}
                className={`absolute -inset-1.5 rounded-3xl pointer-events-none transition-opacity duration-300 ${
                  clockGlowCycle > 0 ? 'mts-clock-ambient-shimmer opacity-100' : 'opacity-0'
                }`}
              />
            )}

            {ENABLE_TM_MODULE ? (
              <button
                type="button"
                onClick={handleClockFlipClick}
                className="relative z-10 bg-transparent px-4 py-1.5 rounded-2xl flex items-center gap-3.5 text-xs active:scale-[0.985] transition-transform cursor-pointer select-none group"
                title="Перевернуть рабочую область (MNP ⇄ ТМ)"
              >
                <div className="text-center min-w-[90px]">
                  <div className="font-bold text-[#1D2023] text-sm tabular-nums tracking-wide font-mts-compact">
                    {localTimeStr}
                  </div>
                  <div className="text-[10px] text-[#626C77] font-medium uppercase tracking-tight">
                    ПК ({currentDateStr})
                  </div>
                </div>
                <div className="h-6 w-px bg-[#D5D8DD]/80 group-hover:bg-[#1D2023]/30 transition-colors" />
                <div className="text-center min-w-[90px]">
                  <div className="font-bold text-[#1D2023] text-sm tabular-nums tracking-wide font-mts-compact">
                    {moscowTimeStr}
                  </div>
                  <div className="text-[10px] text-[#626C77] font-medium uppercase tracking-tight">
                    МСК (UTC+3)
                  </div>
                </div>
              </button>
            ) : (
              <div className="relative z-10 bg-transparent px-4 py-1.5 rounded-2xl flex items-center gap-3.5 text-xs select-none">
                <div className="text-center min-w-[90px]">
                  <div className="font-bold text-[#1D2023] text-sm tabular-nums tracking-wide font-mts-compact">
                    {localTimeStr}
                  </div>
                  <div className="text-[10px] text-[#626C77] font-medium uppercase tracking-tight">
                    ПК ({currentDateStr})
                  </div>
                </div>
                <div className="h-6 w-px bg-[#D5D8DD]/80" />
                <div className="text-center min-w-[90px]">
                  <div className="font-bold text-[#1D2023] text-sm tabular-nums tracking-wide font-mts-compact">
                    {moscowTimeStr}
                  </div>
                  <div className="text-[10px] text-[#626C77] font-medium uppercase tracking-tight">
                    МСК (UTC+3)
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Правая часть: Кнопки действий (Свернуть, Руководство, Обновления и Меню Аккаунта) */}
        <div
          className={`flex items-center gap-2 shrink-0 z-10 transition-all duration-300 ease-in-out ${
            isStandbyMode && settings.headerCollapseAnimationEnabled !== false
              ? 'opacity-0 pointer-events-none -translate-y-4'
              : 'opacity-100 translate-y-0'
          }`}
        >
          {/* 1. Кнопка скрыть/развернуть в шапке */}
          {onToggleStandby && (
            <button
              type="button"
              onClick={onToggleStandby}
              title={isStandbyMode ? 'Развернуть рабочее место' : 'Свернуть в режим ожидания'}
              className="w-10 h-10 rounded-2xl bg-[#F4F5F7] hover:bg-gray-200 text-[#1D2023] flex items-center justify-center transition-all cursor-pointer"
            >
              {isStandbyMode ? (
                <Maximize2 className="w-5 h-5 text-[#1D2023]" />
              ) : (
                <Minimize2 className="w-5 h-5 text-[#1D2023]" />
              )}
            </button>
          )}

          {/* 2. Кнопка руководства эксперта (гайд) */}
          {onOpenGuide && (
            <button
              type="button"
              onClick={onOpenGuide}
              title="Руководство эксперта"
              className="w-10 h-10 rounded-2xl bg-[#F4F5F7] hover:bg-red-50 hover:text-[#E30613] text-[#1D2023] flex items-center justify-center transition-colors cursor-pointer"
            >
              <BookOpen className="w-5 h-5" />
            </button>
          )}

          {/* 3. Кнопка журнала обновлений */}
          {onOpenChangelog && (
            <button
              type="button"
              onClick={onOpenChangelog}
              title="Журнал обновлений (патч-ноуты)"
              className="w-10 h-10 rounded-2xl bg-[#F4F5F7] hover:bg-gray-200 text-[#1D2023] flex items-center justify-center transition-colors cursor-pointer"
            >
              <Wrench className="w-5 h-5 text-[#1D2023]" />
            </button>
          )}

          {/* 3.5. Кнопка и панель «Уведомления» */}
          <div ref={notificationsMenuRef} className="relative">
            <button
              type="button"
              onClick={handleToggleNotifications}
              title="Уведомления"
              aria-label="Уведомления"
              className={`w-10 h-10 rounded-2xl flex items-center justify-center transition-colors cursor-pointer relative ${
                isNotificationsOpen
                  ? 'bg-[#1D2023] text-white'
                  : 'bg-[#F4F5F7] hover:bg-gray-200 text-[#1D2023]'
              }`}
            >
              <Bell className="w-5 h-5" />
              {hasUnreadNotifications && !isNotificationsOpen && (
                <span className="absolute top-2 right-2.5 w-2 h-2 rounded-full bg-[#E30613] ring-2 ring-white" />
              )}
            </button>

            {isNotificationsOpen && (
              <div className="absolute right-0 top-12 z-50 w-88 sm:w-96 bg-white rounded-3xl border border-[#EBECEF] shadow-xl p-3 animate-in fade-in zoom-in-95 duration-150 font-mts-compact">
                <div className="flex items-center justify-between px-1 pb-2.5 border-b border-[#F1F3F5]">
                  <span className="text-[14px] font-bold text-[#1D2023] font-mts-wide">
                    Уведомления
                  </span>
                  <div className="flex items-center gap-1">
                    {notificationsHistory.length > 0 && (
                      <button
                        type="button"
                        onClick={() => clearNotificationHistory()}
                        title="Очистить историю уведомлений"
                        className="w-7 h-7 rounded-xl text-[#626C77] hover:text-[#E30613] hover:bg-red-50 flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsNotificationsOpen(false)}
                      title="Закрыть"
                      className="w-7 h-7 rounded-xl bg-[#F4F5F7] hover:bg-[#EAECEF] text-[#626C77] hover:text-[#1D2023] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Компактные фильтры категорий */}
                <div className="mt-2 p-1 bg-[#F4F5F7] rounded-xl grid grid-cols-3 gap-1">
                  {(
                    [
                      { id: 'all', label: 'Все' },
                      { id: 'calls', label: 'Звонки' },
                      { id: 'network', label: 'Сеть и КПЭ' },
                    ] as const
                  ).map((tab) => {
                    const active = notificationFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setNotificationFilter(tab.id)}
                        className={`h-7 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                          active
                            ? 'bg-white text-[#1D2023] shadow-2xs'
                            : 'text-[#626C77] hover:text-[#1D2023]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-2 max-h-[360px] overflow-y-auto space-y-1.5 pr-0.5">
                  {(() => {
                    const isStrictCallEntry = (entry: NotificationHistoryEntry): boolean => {
                      const cat = getNotificationCategoryMeta({
                        kind: entry.kind,
                        badgeText: entry.badgeText,
                        phone: entry.phone,
                      }).category;
                      if (cat !== 'call') return false;
                      const badgeUpper = (entry.badgeText || '').trim().toUpperCase();
                      return (
                        entry.kind === 'call_reminder' ||
                        badgeUpper === 'ЗВОНОК' ||
                        badgeUpper.startsWith('ПОПЫТКА')
                      );
                    };

                    const filteredEntries = notificationsHistory.filter((entry) => {
                      if (notificationFilter === 'all') return true;
                      const strictCall = isStrictCallEntry(entry);
                      return notificationFilter === 'calls' ? strictCall : !strictCall;
                    });

                    if (filteredEntries.length === 0) {
                      return (
                        <div className="py-10 px-4 text-center">
                          <div className="text-[13px] font-medium text-[#8C949E]">
                            Пока нет уведомлений
                          </div>
                        </div>
                      );
                    }

                    const isPhoneNumberLike = (val?: string) => {
                      const v = (val || '').trim();
                      if (!v) return false;
                      return /^(?:\+?7|8)[\s(-]*\d{3}/.test(v);
                    };

                    return filteredEntries.map((entry) => {
                      const timeFormatted = new Date(entry.timestamp).toLocaleTimeString('ru-RU', {
                        hour: '2-digit',
                        minute: '2-digit',
                      });
                      const catMeta = getNotificationCategoryMeta({
                        kind: entry.kind,
                        badgeText: entry.badgeText,
                        phone: entry.phone,
                      });
                      const rawPhone = (entry.phone || '').trim();
                      const rawTitle = (entry.title || '').trim();
                      const rawSub = (entry.subtitle || '').trim();

                      const phoneIsNumber = isPhoneNumberLike(rawPhone);
                      const isCallReminder = catMeta.category === 'call';

                      let mainTitle = rawTitle || rawPhone;
                      let sourceLabel = '';
                      let subLine = '';

                      if (phoneIsNumber || isCallReminder) {
                        mainTitle = rawPhone || rawTitle;
                        const candidateSub =
                          rawSub && rawSub.toLowerCase() !== mainTitle.toLowerCase()
                            ? rawSub
                            : rawTitle && rawTitle.toLowerCase() !== mainTitle.toLowerCase()
                            ? rawTitle
                            : '';
                        subLine =
                          candidateSub ||
                          (isCallReminder ? 'Требуется исходящий вызов' : '');
                      } else {
                        mainTitle = rawTitle || rawPhone;
                        sourceLabel =
                          rawPhone && rawPhone.toLowerCase() !== mainTitle.toLowerCase()
                            ? rawPhone
                            : '';
                        if (
                          rawSub &&
                          rawSub.toLowerCase() !== mainTitle.toLowerCase() &&
                          rawSub.toLowerCase() !== sourceLabel.toLowerCase()
                        ) {
                          subLine = rawSub;
                        }
                      }

                      return (
                        <div
                          key={entry.id}
                          className="p-3 rounded-2xl bg-[#F8F9FB] hover:bg-[#F2F3F7] border border-[#EBECEF] transition-colors text-left"
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider shrink-0 ${catMeta.badgeClass}`}
                            >
                              {entry.badgeText || catMeta.defaultBadge}
                            </span>
                            <span className="text-[11px] font-medium text-[#8C949E] tabular-nums truncate">
                              {sourceLabel ? `${sourceLabel} · ${timeFormatted}` : timeFormatted}
                            </span>
                          </div>
                          <div className="text-[13px] font-bold text-[#1D2023] leading-snug break-words tabular-nums">
                            {mainTitle}
                          </div>
                          {subLine && (
                            <div className="mt-0.5 text-[12px] text-[#626C77] leading-snug line-clamp-2">
                              {subLine}
                            </div>
                          )}
                        </div>
                      );
                    });
                  })()}
                </div>
              </div>
            )}
          </div>

          {/* 4. Кнопка «Аккаунт» с выпадающим меню: Вход/Регистрация, Уведомления, Звук, Настройки и обновление */}
          <div ref={accountMenuRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setIsAccountMenuOpen((prev) => {
                    const next = !prev;
                    if (next) setIsNotificationsOpen(false);
                    return next;
                  });
                }}
                title={
                  activeAccount
                    ? `Аккаунт: ${activeAccount.fullName || activeAccount.login}`
                    : 'Меню аккаунта (Вход, Уведомления, Звук, Настройки)'
                }
                aria-label="Аккаунт"
                className={`w-10 h-10 rounded-2xl flex items-center justify-center transition-colors cursor-pointer relative ${
                  isAccountMenuOpen
                    ? 'bg-[#1D2023] text-white'
                    : 'bg-[#F4F5F7] hover:bg-gray-200 text-[#1D2023]'
                }`}
              >
                <User className="w-5 h-5" />
              </button>

              {isAccountMenuOpen && (
                <div className="absolute right-0 top-12 z-50 w-[300px] bg-white rounded-3xl border border-[#EBECEF] shadow-xl p-2 animate-in fade-in zoom-in-95 duration-150 font-mts-compact">
                  {/* 1. Блок Входа / Регистрации или активного профиля */}
                  {activeAccount ? (
                    <div className="mb-1.5 space-y-1.5">
                      {(() => {
                        const matchedOrgAccount = orgAccounts.find(
                          (a) =>
                            a.login.trim().toLowerCase() ===
                            activeAccount.login.trim().toLowerCase()
                        );
                        const effectiveAccount = matchedOrgAccount
                          ? { ...activeAccount, ...matchedOrgAccount }
                          : activeAccount;
                        const resolvedRole = matchedOrgAccount
                          ? resolveAccountRole(matchedOrgAccount)
                          : currentRoleProp || resolveAccountRole(activeAccount);
                        const effectiveSupervisor =
                          matchedOrgAccount
                            ? isSupervisorRole(resolvedRole)
                            : isSupervisorReaderProp ?? isSupervisorRole(resolvedRole);
                        const formattedDisplayName =
                          formatPersonFullName(effectiveAccount.fullName) ||
                          effectiveAccount.login;
                        const profileCaption = getProfileSupervisorCaption(
                          {
                            ...effectiveAccount,
                            role: resolvedRole,
                          },
                          orgAccounts
                        );
                        return (
                          <>
                            <div className="p-3 rounded-2xl bg-[#F8F9FB] border border-[#EBECEF] flex items-start justify-between gap-2.5">
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-[13px] font-bold text-[#1D2023] leading-snug break-words">
                                    {formattedDisplayName}
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                                      effectiveSupervisor
                                        ? 'bg-[#1D2023] text-white'
                                        : 'bg-[#EBECEF] text-[#1D2023]'
                                    }`}
                                  >
                                    {getRoleDisplayLabel(resolvedRole)}
                                  </span>
                                </div>
                                <div className="text-[11px] text-[#626C77] mt-1 break-all">
                                  Логин:{' '}
                                  <span className="font-semibold text-[#1D2023]">
                                    {activeAccount.login}
                                  </span>
                                </div>
                                {profileCaption && (
                                  <div className="text-[11px] text-[#626C77] mt-0.5 leading-snug break-words">
                                    {profileCaption.label}:{' '}
                                    <span
                                      className={
                                        profileCaption.isAssigned
                                          ? 'font-semibold text-[#1D2023]'
                                          : 'font-medium text-[#8C95A0]'
                                      }
                                    >
                                      {profileCaption.value}
                                    </span>
                                  </div>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsAccountMenuOpen(false);
                                  onLogoutAccount?.();
                                }}
                                title="Выйти из аккаунта"
                                className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-[#EBECEF] text-[#626C77] hover:text-[#1D2023] border border-[#EBECEF] text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                              >
                                <LogOut className="w-3 h-3" />
                                <span>Выйти</span>
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                setIsAccountMenuOpen(false);
                                onOpenAccountModal?.();
                              }}
                              className="w-full px-3.5 py-2 rounded-2xl hover:bg-[#F2F3F7] flex items-center gap-3 text-left transition-colors cursor-pointer"
                            >
                              <div className="w-8 h-8 rounded-xl bg-[#F4F5F7] text-[#1D2023] flex items-center justify-center shrink-0">
                                <Shield className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <div className="text-[13px] font-bold text-[#1D2023]">
                                  {effectiveSupervisor ? 'Профиль и роли' : 'Профиль и доступ'}
                                </div>
                                <div className="text-[11px] text-[#626C77]">
                                  {effectiveSupervisor
                                    ? 'Сотрудники, роли и подгруппы'
                                    : 'Данные профиля и подгруппа'}
                                </div>
                              </div>
                            </button>
                          </>
                        );
                      })()}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setIsAccountMenuOpen(false);
                        onOpenAccountModal?.();
                      }}
                      className="w-full px-3.5 py-2.5 mb-1 rounded-2xl bg-[#F8F9FB] hover:bg-[#F2F3F7] border border-[#EBECEF] flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-xl bg-[#F4F5F7] text-[#1D2023] flex items-center justify-center shrink-0">
                          <LogIn className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-[13px] font-bold text-[#1D2023]">
                            Вход / Регистрация
                          </div>
                          <div className="text-[11px] text-[#626C77]">
                            Войти в свой профиль
                          </div>
                        </div>
                      </div>
                    </button>
                  )}

                  {/* 2. Звук уведомлений */}
                  <button
                    type="button"
                    onClick={onToggleSound}
                    className="w-full px-3.5 py-2.5 rounded-2xl hover:bg-[#F5F6F8] flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                          settings.soundEnabled
                            ? 'bg-[#F4F5F7] text-[#1D2023]'
                            : 'bg-[#F4F5F7] text-[#626C77]'
                        }`}
                      >
                        {settings.soundEnabled ? (
                          <Volume2 className="w-4 h-4" />
                        ) : (
                          <VolumeX className="w-4 h-4" />
                        )}
                      </span>
                      <span className="text-[13px] font-semibold text-[#1D2023]">
                        Звук
                      </span>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                        settings.soundEnabled
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-[#F4F5F7] text-[#626C77]'
                      }`}
                    >
                      {settings.soundEnabled ? 'Вкл' : 'Выкл'}
                    </span>
                  </button>

                  {/* 3. Настройки */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsAccountMenuOpen(false);
                      onOpenSettings();
                    }}
                    className="w-full px-3.5 py-2.5 rounded-2xl hover:bg-[#F5F6F8] flex items-center gap-3 text-left transition-colors cursor-pointer"
                  >
                    <span className="w-8 h-8 rounded-xl bg-[#F4F5F7] text-[#1D2023] flex items-center justify-center shrink-0">
                      <Settings className="w-4 h-4" />
                    </span>
                    <span className="text-[13px] font-semibold text-[#1D2023]">
                      Настройки
                    </span>
                  </button>
                </div>
              )}
          </div>
        </div>
      </div>
    </header>
  );
};
