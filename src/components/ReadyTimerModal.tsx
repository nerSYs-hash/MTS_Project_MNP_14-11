import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Plus, ExternalLink, Minimize2 } from 'lucide-react';
import { formatSecondsToHms } from '../utils/urmStatSync';
import { downloadAsarFile } from '../utils/updateManager';
import {
  acquireDetachedWidgetSlot,
  releaseDetachedWidgetSlot,
  resizeSharedPipToFit,
  DetachedSlotHandle,
} from '../utils/detachedWindow';

export interface ReadyTimerProps {
  isOpen: boolean;
  onClose: () => void;
  remainingSeconds: number;
  targetSeconds: number;
  isRunning: boolean;
  favorites: number[];
  scale?: number;
  onChangeScale?: (nextScale: number) => void;
  onApplyDuration: (totalSeconds: number) => void;
  onToggleRun: () => void;
  onReset: () => void;
  onAddFavorite: (totalSeconds: number) => void;
  onRemoveFavorite: (totalSeconds: number) => void;
  forceFallbackInDom?: boolean;
  nativeError?: string | null;
}

export const ReadyTimerModal: React.FC<ReadyTimerProps> = ({
  isOpen,
  onClose,
  remainingSeconds,
  targetSeconds,
  isRunning,
  favorites,
  scale = 1,
  onChangeScale,
  onApplyDuration,
  onToggleRun,
  onReset,
  onAddFavorite,
  onRemoveFavorite,
  forceFallbackInDom = false,
  nativeError = null,
}) => {
  const [windowPos, setWindowPos] = useState<{ x: number; y: number }>(() => ({
    x: typeof window !== 'undefined' ? Math.max(20, window.innerWidth - 360) : 520,
    y: 120,
  }));

  const [localScale, setLocalScale] = useState<number>(scale || 1);
  const activeScale = onChangeScale ? scale : localScale;
  const updateScale = (next: number) => {
    const clamped = Math.max(0.85, Math.min(2.25, Number(next.toFixed(2))));
    setLocalScale(clamped);
    onChangeScale?.(clamped);
  };

  const [detachedSlot, setDetachedSlot] = useState<DetachedSlotHandle | null>(null);
  const [detachBlockedHint, setDetachBlockedHint] = useState(false);
  const [asarDownloadMsg, setAsarDownloadMsg] = useState<string | null>(null);
  const [isDownloadingAsar, setIsDownloadingAsar] = useState(false);
  const timerWrapRef = useRef<HTMLDivElement | null>(null);

  const initH = Math.floor(targetSeconds / 3600);
  const initM = Math.floor((targetSeconds % 3600) / 60);
  const initS = targetSeconds % 60;

  const [hoursInput, setHoursInput] = useState<string>(String(initH));
  const [minutesInput, setMinutesInput] = useState<string>(String(initM));
  const [secondsInput, setSecondsInput] = useState<string>(String(initS));

  useEffect(() => {
    setHoursInput(String(Math.floor(targetSeconds / 3600)));
    setMinutesInput(String(Math.floor((targetSeconds % 3600) / 60)));
    setSecondsInput(String(targetSeconds % 60));
  }, [targetSeconds]);

  // Освобождение слота внешнего окна при закрытии таймера или размонтировании
  useEffect(() => {
    if (!isOpen && detachedSlot) {
      releaseDetachedWidgetSlot('ready-timer');
      setDetachedSlot(null);
    }
  }, [isOpen, detachedSlot]);

  useEffect(() => {
    return () => {
      releaseDetachedWidgetSlot('ready-timer');
    };
  }, []);

  // Подстраховка на случай закрытия PiP-окна пользователем
  useEffect(() => {
    if (!detachedSlot) return;
    const pollId = window.setInterval(() => {
      if (detachedSlot.win.closed) {
        releaseDetachedWidgetSlot('ready-timer');
        setDetachedSlot(null);
      }
    }, 600);
    return () => window.clearInterval(pollId);
  }, [detachedSlot]);

  const isPausedMidway = !isRunning && remainingSeconds > 0 && remainingSeconds < targetSeconds;
  const isWorkCompactMode = isRunning || isPausedMidway;

  // Автоматическая подгонка размера общего компактного окна поверх всех программ
  useEffect(() => {
    if (!detachedSlot || detachedSlot.win.closed) return;
    const raf = requestAnimationFrame(() => {
      resizeSharedPipToFit();
    });
    return () => cancelAnimationFrame(raf);
  }, [detachedSlot, isWorkCompactMode, activeScale, favorites.length]);

  const dragWindowRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ active: false, startX: 0, startY: 0, origX: 0, origY: 0 });

  const isElectronShell =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { electronAPI?: { isElectron?: boolean } }).electronAPI?.isElectron);

  // Если работает нативное выносное окно Electron за пределами приложения — не дублируем внутри DOM
  const hasNativeElectronOverlay =
    !forceFallbackInDom &&
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { electronAPI?: { hasExternalOverlays?: boolean } }).electronAPI
        ?.hasExternalOverlays
    );

  if (!isOpen || hasNativeElectronOverlay) return null;

  const isDetached = Boolean(detachedSlot && !detachedSlot.win.closed);

  const handleOpenExternalWindow = async () => {
    if (detachedSlot && !detachedSlot.win.closed) {
      try {
        detachedSlot.win.focus();
      } catch {
        // ignore
      }
      return;
    }
    setDetachBlockedHint(false);
    const s = activeScale;
    const initialWidth = isWorkCompactMode ? Math.round(320 * s + 28) : Math.round(330 * s + 28);
    const initialHeight = isWorkCompactMode ? Math.round(72 * s + 24) : Math.round(285 * s + 28);

    const slot = await acquireDetachedWidgetSlot({
      slotId: 'ready-timer',
      initialWidth,
      initialHeight,
      onClosed: () => {
        setDetachedSlot(null);
      },
    });

    if (slot) {
      setDetachedSlot(slot);
    } else {
      setDetachBlockedHint(true);
      window.setTimeout(() => setDetachBlockedHint(false), 6000);
    }
  };

  const handleReattachToMain = () => {
    releaseDetachedWidgetSlot('ready-timer');
    setDetachedSlot(null);
  };

  const handleWindowDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDetached) return;
    if ((e.target as HTMLElement).closest('button, input, [data-pull-tab="true"]')) return;
    e.preventDefault();
    dragWindowRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: windowPos.x,
      origY: windowPos.y,
    };

    const onMove = (ev: PointerEvent) => {
      if (!dragWindowRef.current.active) return;
      const dx = ev.clientX - dragWindowRef.current.startX;
      const dy = ev.clientY - dragWindowRef.current.startY;
      setWindowPos({
        x: dragWindowRef.current.origX + dx,
        y: dragWindowRef.current.origY + dy,
      });
    };

    const onUp = () => {
      dragWindowRef.current.active = false;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Полукруглый полупрозрачный язычок справа от таймера для растягивания (увеличения цифр и кнопок)
  const handlePullTabStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const tabEl = e.currentTarget;
    try {
      tabEl.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const startScreenX = e.screenX;
    const startScale = activeScale;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.screenX - startScreenX;
      const next = startScale + dx / 170;
      updateScale(next);
    };

    const onUp = (ev: PointerEvent) => {
      try {
        tabEl.releasePointerCapture(ev.pointerId);
      } catch {
        // ignore
      }
      tabEl.removeEventListener('pointermove', onMove);
      tabEl.removeEventListener('pointerup', onUp);
      tabEl.removeEventListener('pointercancel', onUp);
    };

    tabEl.addEventListener('pointermove', onMove);
    tabEl.addEventListener('pointerup', onUp);
    tabEl.addEventListener('pointercancel', onUp);
  };

  const computeTotalSecondsFromInputs = (): number => {
    const h = Math.max(0, Math.floor(Number(hoursInput) || 0));
    const m = Math.max(0, Math.floor(Number(minutesInput) || 0));
    const s = Math.max(0, Math.floor(Number(secondsInput) || 0));
    return h * 3600 + m * 60 + s;
  };

  const normalizeInputsToHms = (totalSec: number) => {
    const safe = Math.max(0, Math.floor(totalSec));
    const normH = Math.floor(safe / 3600);
    const normM = Math.floor((safe % 3600) / 60);
    const normS = safe % 60;
    setHoursInput(String(normH));
    setMinutesInput(String(normM));
    setSecondsInput(String(normS));
  };

  const handleSetTime = () => {
    const total = computeTotalSecondsFromInputs();
    if (total <= 0) return;
    normalizeInputsToHms(total);
    onApplyDuration(total);
  };

  const handleSaveToFavorites = () => {
    const total = computeTotalSecondsFromInputs() || targetSeconds;
    if (total <= 0) return;
    normalizeInputsToHms(total);
    onApplyDuration(total);
    onAddFavorite(total);
  };

  const handleSelectFavorite = (favSeconds: number) => {
    normalizeInputsToHms(favSeconds);
    onApplyDuration(favSeconds);
  };

  // Пропорциональные размеры для четкого масштабирования цифр и кнопок при вытягивании за полукруглый язычок
  const s = activeScale;
  const boxHeightPx = Math.round(36 * s);
  const timeFontPx = Math.round(18 * s);
  const btnFontPx = Math.round(12 * s);
  const timePadXPx = Math.round(12 * s);
  const btnPadXPx = Math.round(14 * s);
  const cardPadXPx = Math.round(13 * s);
  const cardPadYPx = Math.round(10 * s);
  const gapPx = Math.round(9 * s);
  const innerRadiusPx = Math.round(12 * Math.min(1.45, s));
  const outerRadiusPx = Math.round(16 * Math.min(1.45, s));
  const pullTabHeightPx = Math.max(32, Math.round(36 * s));
  const pullTabWidthPx = Math.max(15, Math.round(16 * Math.min(1.35, s)));

  const timerContent = (
    <div
      ref={timerWrapRef}
      style={
        isDetached
          ? undefined
          : {
              left: `${windowPos.x}px`,
              top: `${windowPos.y}px`,
            }
      }
      className={`${
        isDetached ? 'inline-flex items-center' : 'fixed z-50 inline-flex items-center'
      } font-mts-compact select-none`}
      role="dialog"
      aria-label="Таймер Ready"
    >
      {/* Основной прямоугольный корпус таймера */}
      <div
        onPointerDown={isWorkCompactMode ? handleWindowDragStart : undefined}
        style={{
          borderRadius: `${outerRadiusPx}px`,
          padding: isWorkCompactMode ? `${cardPadYPx}px ${cardPadXPx}px` : undefined,
          width: isWorkCompactMode ? 'auto' : `${Math.max(300, Math.round(300 * s))}px`,
        }}
        className={`bg-white border border-[#EBECEF] shadow-2xl overflow-hidden transition-shadow ${
          isWorkCompactMode && !isDetached ? 'cursor-move' : ''
        }`}
      >
        {isWorkCompactMode ? (
          /* СВЕРНУТЫЙ РАБОЧИЙ РЕЖИМ: 3 элемента (время ЧЧ:ММ:СС и две кнопки) + иконка выноса если ещё внутри окна */
          <div style={{ gap: `${gapPx}px` }} className="flex items-center">
            <div
              style={{
                height: `${boxHeightPx}px`,
                padding: `0 ${timePadXPx}px`,
                borderRadius: `${innerRadiusPx}px`,
              }}
              className={`border flex items-center justify-center ${
                isRunning
                  ? 'bg-[#F8F9FB] border-[#0077FF]'
                  : 'bg-[#F8F9FB] border-[#E4E7EC]'
              }`}
            >
              <span
                style={{ fontSize: `${timeFontPx}px` }}
                className="font-black text-[#1D2023] font-mts-extended tabular-nums tracking-tight leading-none"
              >
                {formatSecondsToHms(remainingSeconds)}
              </span>
            </div>

            <button
              type="button"
              onClick={onToggleRun}
              style={{
                height: `${boxHeightPx}px`,
                padding: `0 ${btnPadXPx}px`,
                borderRadius: `${innerRadiusPx}px`,
                fontSize: `${btnFontPx}px`,
              }}
              className={`font-bold transition-all cursor-pointer flex items-center justify-center whitespace-nowrap ${
                isRunning
                  ? 'bg-[#1D2023] hover:bg-[#2F343A] text-white'
                  : 'bg-[#FF0023] hover:bg-[#E30613] text-white'
              }`}
            >
              {isRunning ? 'Пауза' : 'Старт'}
            </button>

            <button
              type="button"
              onClick={onReset}
              style={{
                height: `${boxHeightPx}px`,
                padding: `0 ${Math.round(12 * s)}px`,
                borderRadius: `${innerRadiusPx}px`,
                fontSize: `${btnFontPx}px`,
              }}
              className="bg-[#F2F3F7] hover:bg-[#E5E7EB] font-bold text-[#1D2023] transition-colors cursor-pointer flex items-center justify-center whitespace-nowrap"
            >
              Сброс
            </button>

            {!isDetached && (
              <button
                type="button"
                onClick={handleOpenExternalWindow}
                title="Вынести таймер в отдельное окно за пределы программы"
                aria-label="Вынести за окно"
                style={{
                  height: `${boxHeightPx}px`,
                  width: `${boxHeightPx}px`,
                  borderRadius: `${innerRadiusPx}px`,
                }}
                className="bg-[#F2F3F7] hover:bg-[#E5E7EB] text-[#1D2023] transition-colors cursor-pointer flex items-center justify-center shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5 stroke-[2.2]" />
              </button>
            )}
          </div>
        ) : (
          /* РЕЖИМ НАСТРОЙКИ ДО ЗАПУСКА */
          <>
            <div
              onPointerDown={handleWindowDragStart}
              className={`px-3.5 py-2.5 border-b border-[#EBECEF] flex items-center justify-between ${
                isDetached ? '' : 'cursor-move'
              } select-none`}
            >
              <h3 className="text-sm font-bold text-[#1D2023] font-mts-extended tracking-tight">
                Таймер Ready
              </h3>
              <div className="flex items-center gap-1.5">
                {!isDetached ? (
                  <button
                    type="button"
                    onClick={handleOpenExternalWindow}
                    title="Вынести таймер в отдельное окно за пределы программы"
                    aria-label="Отдельное окно"
                    className="h-7 px-2.5 rounded-full bg-[#F2F3F7] hover:bg-[#E5E7EB] text-[#1D2023] text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <ExternalLink className="w-3 h-3 stroke-[2.2]" />
                    <span>За окно</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleReattachToMain}
                    title="Вернуть таймер внутрь основного окна"
                    aria-label="Вернуть в программу"
                    className="h-7 px-2 rounded-full bg-[#F2F3F7] hover:bg-[#E5E7EB] text-[#1D2023] text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <Minimize2 className="w-3 h-3 stroke-[2.2]" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    releaseDetachedWidgetSlot('ready-timer');
                    setDetachedSlot(null);
                    onClose();
                  }}
                  aria-label="Закрыть"
                  className="w-7 h-7 rounded-full bg-[#F2F3F7] hover:bg-[#E5E7EB] text-[#1D2023] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5 stroke-[2]" />
                </button>
              </div>
            </div>

            <div className="p-3.5 space-y-3">
              {(detachBlockedHint || nativeError) && (
                <div className="px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 leading-snug space-y-1">
                  {nativeError ? (
                    <div>
                      Ошибка внешнего окна: <strong>{nativeError}</strong>
                    </div>
                  ) : isElectronShell ? (
                    <>
                      <div>
                        Сейчас запущен <strong>старый .exe</strong> (из другой папки или портативный). Запустите <code>.exe</code> прямо из той папки, где вы заменили <code>resources\app.asar</code>.
                      </div>
                      <div className="text-[10px] font-mono text-amber-800/90 break-all">
                        Запущено из: {decodeURIComponent(window.location.href)}
                      </div>
                    </>
                  ) : (
                    <div>
                      Для отдельного виджета без рамки браузера используйте Chrome/Edge с поддержкой Picture-in-Picture либо ПК-версию (<code>.exe</code>).
                    </div>
                  )}
                </div>
              )}

              {/* Компактная строка: Время ЧЧ:ММ:СС + 2 кнопки */}
              <div style={{ gap: `${gapPx}px` }} className="flex items-center">
                <div
                  style={{
                    height: `${boxHeightPx}px`,
                    padding: `0 ${timePadXPx}px`,
                    borderRadius: `${innerRadiusPx}px`,
                  }}
                  className="flex-1 bg-[#F8F9FB] border border-[#E4E7EC] flex items-center justify-center"
                >
                  <span
                    style={{ fontSize: `${timeFontPx}px` }}
                    className="font-black text-[#1D2023] font-mts-extended tabular-nums tracking-tight leading-none"
                  >
                    {formatSecondsToHms(remainingSeconds)}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const total = computeTotalSecondsFromInputs();
                    if (total > 0 && total !== targetSeconds) {
                      normalizeInputsToHms(total);
                      onApplyDuration(total);
                    }
                    onToggleRun();
                  }}
                  style={{
                    height: `${boxHeightPx}px`,
                    padding: `0 ${btnPadXPx}px`,
                    borderRadius: `${innerRadiusPx}px`,
                    fontSize: `${btnFontPx}px`,
                  }}
                  className="bg-[#FF0023] hover:bg-[#E30613] text-white font-bold transition-all cursor-pointer flex items-center justify-center whitespace-nowrap"
                >
                  Старт
                </button>

                <button
                  type="button"
                  onClick={onReset}
                  style={{
                    height: `${boxHeightPx}px`,
                    padding: `0 ${Math.round(12 * s)}px`,
                    borderRadius: `${innerRadiusPx}px`,
                    fontSize: `${btnFontPx}px`,
                  }}
                  className="bg-[#F2F3F7] hover:bg-[#E5E7EB] font-bold text-[#1D2023] transition-colors cursor-pointer flex items-center justify-center whitespace-nowrap"
                >
                  Сброс
                </button>
              </div>

              {/* Компактная настройка времени (единое поле Ч : М : С + ОК) */}
              <div className="pt-2.5 border-t border-[#EBECEF]">
                <div className="flex items-center gap-1.5">
                  <div className="flex-1 h-8 px-2.5 rounded-xl bg-white border border-[#D5D8DD] focus-within:border-[#0077FF] focus-within:ring-1 focus-within:ring-[#0077FF]/30 flex items-center justify-center transition-all">
                    <label className="inline-flex items-baseline justify-center cursor-text">
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={99}
                        value={hoursInput}
                        onChange={(e) => setHoursInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSetTime();
                        }}
                        className="w-7 text-right text-xs font-bold text-[#1D2023] tabular-nums bg-transparent focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        aria-label="Часы"
                      />
                      <span className="text-[11px] font-medium text-[#8C95A0] ml-0.5 select-none">ч</span>
                    </label>

                    <span className="text-[#C8CDD5] font-bold text-xs mx-2 select-none">:</span>

                    <label className="inline-flex items-baseline justify-center cursor-text">
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={9999}
                        value={minutesInput}
                        onChange={(e) => setMinutesInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSetTime();
                        }}
                        className="w-7 text-right text-xs font-bold text-[#1D2023] tabular-nums bg-transparent focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        aria-label="Минуты"
                      />
                      <span className="text-[11px] font-medium text-[#8C95A0] ml-0.5 select-none">м</span>
                    </label>

                    <span className="text-[#C8CDD5] font-bold text-xs mx-2 select-none">:</span>

                    <label className="inline-flex items-baseline justify-center cursor-text">
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={99999}
                        value={secondsInput}
                        onChange={(e) => setSecondsInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSetTime();
                        }}
                        className="w-7 text-right text-xs font-bold text-[#1D2023] tabular-nums bg-transparent focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        aria-label="Секунды"
                      />
                      <span className="text-[11px] font-medium text-[#8C95A0] ml-0.5 select-none">с</span>
                    </label>
                  </div>

                  <button
                    type="button"
                    onClick={handleSetTime}
                    className="h-8 px-3 rounded-xl bg-[#F2F3F7] hover:bg-[#E5E7EB] text-xs font-bold text-[#1D2023] transition-colors cursor-pointer shrink-0"
                  >
                    ОК
                  </button>
                </div>
              </div>

              {/* Избранное время + кнопка сохранения прямо в ряду пресетов */}
              <div className="space-y-1.5 pt-2.5 border-t border-[#EBECEF]">
                <span className="text-[11px] font-semibold text-[#8C95A0] block">Избранное</span>
                <div className="flex flex-wrap items-center gap-1.5 pt-1 pr-1 max-h-28 overflow-y-auto">
                  {favorites.map((favSec) => {
                    const isSelected = favSec === targetSeconds;
                    return (
                      <div key={`fav-${favSec}`} className="relative group inline-flex">
                        <button
                          type="button"
                          onClick={() => handleSelectFavorite(favSec)}
                          className={`h-7 px-2.5 rounded-xl border text-xs font-bold text-[#1D2023] tabular-nums transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-[#F2F7FF] border-[#0077FF] text-[#0055CC]'
                              : 'bg-[#F8F9FB] border-[#EBECEF] hover:bg-[#F2F3F7]'
                          }`}
                        >
                          {formatSecondsToHms(favSec)}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveFavorite(favSec);
                          }}
                          aria-label="Удалить из избранного"
                          title="Удалить"
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-white border border-[#D5D8DD] hover:bg-[#FF0032] hover:border-[#FF0032] text-[#626C77] hover:text-white shadow-xs flex items-center justify-center transition-all cursor-pointer"
                        >
                          <X className="w-2.5 h-2.5 stroke-[2.5]" />
                        </button>
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={handleSaveToFavorites}
                    title="Сохранить текущее время в избранное"
                    className="h-7 px-2.5 rounded-xl border border-dashed border-[#C8CDD5] hover:border-[#0077FF] hover:bg-[#F2F7FF] text-[#626C77] hover:text-[#0077FF] text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3 h-3 stroke-[2.5]" />
                    <span>Сохранить</span>
                  </button>
                </div>
              </div>

              {isElectronShell && (
                <div className="pt-1.5 border-t border-[#EBECEF] space-y-1">
                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      disabled={isDownloadingAsar}
                      onClick={async () => {
                        setIsDownloadingAsar(true);
                        setAsarDownloadMsg(null);
                        try {
                          await downloadAsarFile('app.asar');
                          setAsarDownloadMsg('Скачан app.asar — закройте .exe и замените resources\\app.asar');
                        } catch {
                          setAsarDownloadMsg('Скачайте app.asar из веб-версии в браузере (Настройки → Обновления)');
                        } finally {
                          setIsDownloadingAsar(false);
                        }
                      }}
                      title="Для нативного прозрачного выноса замените app.asar в папке resources и перезапустите .exe"
                      className="text-[11px] font-bold text-[#0077FF] hover:text-[#0055CC] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {isDownloadingAsar ? 'Загрузка app.asar...' : 'Обновить app.asar (resources)'}
                    </button>
                  </div>
                  {asarDownloadMsg && (
                    <div className="text-[10.5px] text-[#626C77] text-right leading-snug">
                      {asarDownloadMsg}
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* ПОЛУКРУГЛЫЙ ПОЛУПРОЗРАЧНЫЙ ЯЗЫЧОК СПРАВА ОТ ТАЙМЕРА: потяните, чтобы расширить/увеличить цифры и кнопки */}
      <div
        data-pull-tab="true"
        onPointerDown={handlePullTabStart}
        onDoubleClick={() => updateScale(1)}
        title="Потяните, чтобы увеличить или уменьшить таймер"
        style={{
          width: `${pullTabWidthPx}px`,
          height: `${pullTabHeightPx}px`,
        }}
        className="rounded-r-full bg-white/65 hover:bg-white/90 backdrop-blur-xs border border-l-0 border-[#D5D8DD]/90 shadow-md cursor-ew-resize flex items-center justify-center gap-0.5 shrink-0 transition-colors"
      >
        <span className="w-[1.5px] h-3.5 rounded-full bg-[#626C77]/60" />
        <span className="w-[1.5px] h-3.5 rounded-full bg-[#626C77]/60" />
      </div>
    </div>
  );

  if (isDetached && detachedSlot) {
    return createPortal(timerContent, detachedSlot.container);
  }

  return timerContent;
};
