import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  ExternalLink,
  Minimize2,
  Pin,
  PinOff,
  Eye,
  EyeOff,
  Trash2,
  GripHorizontal,
  RefreshCw,
  Share2,
  Send,
} from 'lucide-react';
import {
  CompetitorOperatorItem,
  CompetitorsDockSide,
  KbImageAsset,
  attachScreenshotToCompetitor,
  getAllImageAssetsMapFromIdb,
  loadCompetitorOperators,
  loadCompetitorsUiState,
  publishCompetitorsToNetworkFolder,
  removeScreenshotFromCompetitor,
  reorderCompetitorOperators,
  replaceScreenshotInCompetitor,
  saveCompetitorsUiState,
  sendCompetitorCardToNetworkFolder,
  toggleHideCompetitorOperator,
  togglePinCompetitorOperator,
  updateCompetitorNotes,
} from '../utils/competitorsStore';
import { loadUrmSyncConfig } from '../utils/urmStatSync';
import { loadActiveAccountSession } from './SupervisorAccessModal';
import { NetworkRecipientPicker } from './NetworkRecipientPicker';

interface CompetitorShareRecipient {
  id: string;
  name: string;
  group: string;
}
import {
  DetachedSlotHandle,
  acquireDetachedWidgetSlot,
  isDocumentPipSupported,
  releaseDetachedWidgetSlot,
  resizeSharedPipToFit,
} from '../utils/detachedWindow';

export interface MnpCompetitorsSidePanelProps {
  isOpen: boolean;
  onClose: () => void;
  side: CompetitorsDockSide;
  onToggleSide: () => void;
  isCollapsed: boolean;
  onToggleCollapsed: () => void;
  isDetached: boolean;
  onChangeDetached: (detached: boolean) => void;
  isSupervisorReader?: boolean;
}

interface ElectronApiShape {
  isElectron?: boolean;
  hasExternalOverlays?: boolean;
  competitorsSyncWindow?: (payload: {
    isOpen: boolean;
    isDetached: boolean;
  }) => Promise<{ ok?: boolean; error?: string }>;
  onCompetitorsAction?: (cb: (payload: Record<string, unknown>) => void) => () => void;
  competitorsSendAction?: (payload: Record<string, unknown>) => void;
  overlayDragStart?: (payload: { kind: string }) => void;
  overlayDragMove?: (payload: { kind: string }) => void;
  overlayDragEnd?: (payload: { kind: string }) => void;
}

function getElectronApi(): ElectronApiShape | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { electronAPI?: ElectronApiShape }).electronAPI;
}

interface CompetitorsSurfaceProps {
  mode: 'docked' | 'pip' | 'electron-detached' | 'floating-fallback';
  side: CompetitorsDockSide;
  isCollapsed: boolean;
  isSupervisorReader?: boolean;
  onToggleSide?: () => void;
  onToggleCollapsed: () => void;
  onDetach?: () => void;
  onReattach?: () => void;
  onClose: () => void;
}

const CompetitorsSurface: React.FC<CompetitorsSurfaceProps> = ({
  mode,
  side,
  isCollapsed,
  isSupervisorReader: isSupervisorReaderProp,
  onToggleSide,
  onToggleCollapsed,
  onDetach,
  onReattach,
  onClose,
}) => {
  const [operators, setOperators] = useState<CompetitorOperatorItem[]>(() =>
    loadCompetitorOperators()
  );
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const ui = loadCompetitorsUiState();
    return ui.selectedOperatorId;
  });
  const [imagesMap, setImagesMap] = useState<Record<string, KbImageAsset>>({});
  const [showHiddenDrawer, setShowHiddenDrawer] = useState(false);

  // Редактирование текста условий и публикация в общую сеть для ВС/РГ
  const [isEditingNotes, setIsEditingNotes] = useState(false);
  const [notesDraft, setNotesDraft] = useState('');
  const [isSupervisorState, setIsSupervisorState] = useState<boolean>(
    () => loadUrmSyncConfig().isSupervisorReader === true
  );
  const isSupervisorReader =
    isSupervisorReaderProp !== undefined ? isSupervisorReaderProp : isSupervisorState;
  const [isPublishingToNet, setIsPublishingToNet] = useState(false);
  const [publishFeedback, setPublishFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [isSharePickerOpen, setIsSharePickerOpen] = useState(false);
  const [selectedRecipient, setSelectedRecipient] = useState<CompetitorShareRecipient | null>(null);
  const [isSendingCardShare, setIsSendingCardShare] = useState(false);
  const prevActiveOpIdRef = useRef<string | null>(null);
  const isEditingNotesRef = useRef<boolean>(false);

  // Drag-and-drop файла картинки прямо в блок «Скриншоты»
  const [isDragOverScreenshots, setIsDragOverScreenshots] = useState(false);

  // Адаптивное раскрытие колонки логотипов без скролла при малой высоте окна
  const [viewportHeight, setViewportHeight] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerHeight : 900
  );

  // Полноэкранный просмотр скриншота
  const [lightboxAsset, setLightboxAsset] = useState<KbImageAsset | null>(null);

  // Свободное перетаскивание логотипов для смены мест
  const [draggingLogoId, setDraggingLogoId] = useState<string | null>(null);
  const [dragOverLogoId, setDragOverLogoId] = useState<string | null>(null);
  const [dragPointerPos, setDragPointerPos] = useState<{ x: number; y: number } | null>(null);
  const dragLogoMetaRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    moved: boolean;
    overId: string | null;
  } | null>(null);
  const suppressNextLogoClickRef = useRef(false);

  // Позиция для fallback floating-режима внутри браузера, если PiP заблокирован iframe
  const [floatingPos, setFloatingPos] = useState<{ x: number; y: number }>(() => ({
    x: typeof window !== 'undefined' ? Math.max(24, window.innerWidth - 420) : 420,
    y: 96,
  }));
  const fallbackDragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ active: false, startX: 0, startY: 0, origX: 0, origY: 0 });

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceFileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceTargetRef = useRef<{ operatorId: string; imageId: string } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Контекстное меню по ПКМ (на круглый логотип оператора или на миниатюру скриншота)
  const [competitorContextMenu, setCompetitorContextMenu] = useState<
    | { type: 'operator'; operatorId: string; x: number; y: number }
    | { type: 'screenshot'; operatorId: string; imageId: string; x: number; y: number }
    | null
  >(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!competitorContextMenu) return;
    const ownerDoc = containerRef.current?.ownerDocument || document;
    const handleOutside = (e: MouseEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target as Node)) {
        setCompetitorContextMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCompetitorContextMenu(null);
    };
    ownerDoc.addEventListener('mousedown', handleOutside);
    ownerDoc.addEventListener('keydown', handleKeyDown);
    return () => {
      ownerDoc.removeEventListener('mousedown', handleOutside);
      ownerDoc.removeEventListener('keydown', handleKeyDown);
    };
  }, [competitorContextMenu]);

  useEffect(() => {
    const targetWin =
      mode === 'pip' && containerRef.current
        ? containerRef.current.ownerDocument.defaultView || window
        : window;

    const updateHeight = () => {
      setViewportHeight(targetWin.innerHeight || 900);
    };
    updateHeight();
    targetWin.addEventListener('resize', updateHeight);
    return () => {
      targetWin.removeEventListener('resize', updateHeight);
    };
  }, [mode]);

  const reloadData = useCallback(async () => {
    const loaded = loadCompetitorOperators();
    setOperators(loaded);
    const map = await getAllImageAssetsMapFromIdb();
    setImagesMap(map);
  }, []);

  useEffect(() => {
    reloadData();
    const handleSync = () => {
      reloadData();
      setIsSupervisorState(loadUrmSyncConfig().isSupervisorReader === true);
    };
    const handleUrmCfgSync = () => {
      setIsSupervisorState(loadUrmSyncConfig().isSupervisorReader === true);
    };
    window.addEventListener('mts-competitors-updated', handleSync);
    window.addEventListener('mts-urm-sync-config-changed', handleUrmCfgSync);
    window.addEventListener('mts-org-config-updated', handleUrmCfgSync);
    window.addEventListener('storage', handleSync);

    const api = getElectronApi();
    const unsub = api?.onCompetitorsAction?.((payload) => {
      if (payload?.type === 'state-updated') {
        reloadData();
        const ui = loadCompetitorsUiState();
        setSelectedId(ui.selectedOperatorId);
      }
    });

    return () => {
      window.removeEventListener('mts-competitors-updated', handleSync);
      window.removeEventListener('mts-urm-sync-config-changed', handleUrmCfgSync);
      window.removeEventListener('mts-org-config-updated', handleUrmCfgSync);
      window.removeEventListener('storage', handleSync);
      if (unsub) unsub();
    };
  }, [reloadData]);

  useEffect(() => {
    if (!isSupervisorReader && selectedRecipient?.id === 'all') {
      setSelectedRecipient(null);
    }
  }, [isSupervisorReader, selectedRecipient]);

  const visibleOperators = operators.filter((op) => !op.hidden);
  const hiddenOperators = operators.filter((op) => op.hidden);

  // Карточка условий открыта только тогда, когда пользователь нажал на конкретный логотип;
  // при закрытии карточки (или повторном клике на логотип) остаётся только столбик логотипов.
  const activeOperator = (() => {
    if (selectedId) {
      const found = visibleOperators.find((o) => o.id === selectedId);
      if (found) return found;
    }
    return null;
  })();

  const activeOpId = activeOperator?.id ?? null;

  useEffect(() => {
    isEditingNotesRef.current = isEditingNotes;
  }, [isEditingNotes]);

  useEffect(() => {
    const opChanged = prevActiveOpIdRef.current !== activeOpId;
    prevActiveOpIdRef.current = activeOpId;
    if (opChanged) {
      setIsEditingNotes(false);
      setIsSharePickerOpen(false);
      setSelectedRecipient(null);
      setNotesDraft(activeOperator?.notesText || '');
      setPublishFeedback(null);
    } else if (!isEditingNotesRef.current) {
      setNotesDraft(activeOperator?.notesText || '');
    }
  }, [activeOpId, activeOperator?.notesText]);

  const persistSelection = (nextId: string | null) => {
    setSelectedId(nextId);
    const curUi = loadCompetitorsUiState();
    saveCompetitorsUiState({
      ...curUi,
      side,
      isCollapsed,
      selectedOperatorId: nextId,
    });
  };

  // Автоподгонка размера внешнего окна (Electron / Document PiP) при смене свёрнутости, выборе логотипа или открытии лайтбокса
  useEffect(() => {
    if (mode === 'pip') {
      const raf = requestAnimationFrame(() => {
        resizeSharedPipToFit();
      });
      return () => cancelAnimationFrame(raf);
    }

    if (mode === 'electron-detached') {
      const api = getElectronApi();
      const sendSize = () => {
        const el = containerRef.current;
        if (!el || !api?.competitorsSendAction) return;
        const rect = el.getBoundingClientRect();
        let targetW = Math.ceil(rect.width) + 12;
        let targetH = Math.ceil(rect.height) + 12;
        if (lightboxAsset || isSharePickerOpen) {
          targetW = Math.max(targetW, 520);
          targetH = Math.max(targetH, 520);
        }
        api.competitorsSendAction({
          type: 'resize-window',
          width: Math.max(74, Math.min(840, targetW)),
          height: Math.max(140, Math.min(860, targetH)),
        });
      };
      const raf = requestAnimationFrame(sendSize);
      return () => cancelAnimationFrame(raf);
    }
  }, [
    mode,
    isCollapsed,
    activeOpId,
    showHiddenDrawer,
    visibleOperators.length,
    hiddenOperators.length,
    isEditingNotes,
    activeOperator?.imageIds.length,
    lightboxAsset,
    isSharePickerOpen,
    viewportHeight,
  ]);

  // Вставка скриншота из буфера обмена (Ctrl+V) для выбранного оператора
  useEffect(() => {
    const handlePaste = async (e: ClipboardEvent) => {
      if (!activeOperator) return;
      const items = e.clipboardData?.items;
      if (!items) return;

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            const res = await attachScreenshotToCompetitor(activeOperator.id, file);
            setOperators(res.operators);
            setImagesMap((prev) => ({ ...prev, [res.asset.id]: res.asset }));
            return;
          }
        }
      }
    };

    const targetWin =
      mode === 'pip' && containerRef.current
        ? containerRef.current.ownerDocument.defaultView || window
        : window;

    targetWin.addEventListener('paste', handlePaste as unknown as EventListener);
    return () => {
      targetWin.removeEventListener('paste', handlePaste as unknown as EventListener);
    };
  }, [activeOperator, mode]);

  const attachFilesToActiveOperator = async (files: FileList | File[]) => {
    if (!activeOperator) return;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (f && f.type.startsWith('image/')) {
        const res = await attachScreenshotToCompetitor(activeOperator.id, f);
        setOperators(res.operators);
        setImagesMap((prev) => ({ ...prev, [res.asset.id]: res.asset }));
      }
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || !activeOperator) return;
    await attachFilesToActiveOperator(files);
    e.target.value = '';
  };

  const handleReplaceFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const target = replaceTargetRef.current;
    replaceTargetRef.current = null;
    if (!file || !target || !file.type.startsWith('image/')) {
      e.target.value = '';
      return;
    }
    const res = await replaceScreenshotInCompetitor(target.operatorId, target.imageId, file);
    setOperators(res.operators);
    setImagesMap((prev) => ({ ...prev, [res.asset.id]: res.asset }));
    e.target.value = '';
  };

  const handleScreenshotDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragOverScreenshots) {
      setIsDragOverScreenshots(true);
    }
  };

  const handleScreenshotDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const related = e.relatedTarget as Node | null;
    if (!related || !e.currentTarget.contains(related)) {
      setIsDragOverScreenshots(false);
    }
  };

  const handleScreenshotDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOverScreenshots(false);
    if (!activeOperator) return;

    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      await attachFilesToActiveOperator(e.dataTransfer.files);
      return;
    }

    if (e.dataTransfer?.items) {
      const extracted: File[] = [];
      for (let i = 0; i < e.dataTransfer.items.length; i++) {
        const item = e.dataTransfer.items[i];
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) extracted.push(f);
        }
      }
      if (extracted.length > 0) {
        await attachFilesToActiveOperator(extracted);
      }
    }
  };

  const handleSaveNotes = () => {
    if (!activeOperator) return;
    const updated = updateCompetitorNotes(activeOperator.id, notesDraft);
    setOperators(updated);
    setIsEditingNotes(false);
  };

  const handlePublishToNetwork = async () => {
    if (isPublishingToNet) return;
    const cfg = loadUrmSyncConfig();
    if (!cfg.isSupervisorReader) {
      setPublishFeedback({
        ok: false,
        text: 'Публиковать в общую сеть могут только ВС и РГ',
      });
      return;
    }

    setIsPublishingToNet(true);
    setPublishFeedback(null);
    try {
      if (isEditingNotes && activeOperator) {
        const updated = updateCompetitorNotes(activeOperator.id, notesDraft);
        setOperators(updated);
        setIsEditingNotes(false);
      }
      const session = loadActiveAccountSession();
      const author =
        session?.fullName?.trim() ||
        cfg.operatorName?.trim() ||
        cfg.groupLeaderName?.trim() ||
        cfg.operatorId?.trim() ||
        'Руководитель';
      const res = await publishCompetitorsToNetworkFolder(author);
      if (res.ok) {
        setPublishFeedback({
          ok: true,
          text:
            res.uploadedImages > 0
              ? 'Условия и скриншоты опубликованы'
              : 'Условия опубликованы в сеть',
        });
      } else {
        setPublishFeedback({
          ok: false,
          text: res.error || 'Не удалось опубликовать в сеть',
        });
      }
    } finally {
      setIsPublishingToNet(false);
      window.setTimeout(() => {
        setPublishFeedback(null);
      }, 3500);
    }
  };

  const handleSendCardToColleague = async () => {
    if (!activeOperator || !selectedRecipient || isSendingCardShare) return;
    if (selectedRecipient.id === 'all' && !isSupervisorReader) {
      setSelectedRecipient(null);
      setPublishFeedback({
        ok: false,
        text: 'Массовая рассылка доступна только руководителям (ВС и РГ)',
      });
      return;
    }
    setIsSendingCardShare(true);
    setPublishFeedback(null);
    try {
      let operatorToSend = activeOperator;
      if (isEditingNotes) {
        const updated = updateCompetitorNotes(activeOperator.id, notesDraft);
        setOperators(updated);
        setIsEditingNotes(false);
        operatorToSend = updated.find((o) => o.id === activeOperator.id) || {
          ...activeOperator,
          notesText: notesDraft,
        };
      }

      const cfg = loadUrmSyncConfig();
      const session = loadActiveAccountSession();
      const senderName =
        session?.fullName?.trim() ||
        cfg.operatorName?.trim() ||
        session?.login?.trim() ||
        cfg.operatorId?.trim() ||
        'Сотрудник';
      const senderOperatorId =
        session?.login?.trim() || cfg.operatorId?.trim() || '';

      const res = await sendCompetitorCardToNetworkFolder({
        operator: operatorToSend,
        senderName,
        senderOperatorId,
        targetGroup: selectedRecipient.group,
        targetOperatorId: selectedRecipient.id,
        targetOperatorName: selectedRecipient.name,
      });

      if (res.ok) {
        setIsSharePickerOpen(false);
        setSelectedRecipient(null);
        setPublishFeedback({
          ok: true,
          text:
            selectedRecipient.id === 'all'
              ? `Карточка отправлена: ${selectedRecipient.name}`
              : `Отправлено: ${selectedRecipient.name}`,
        });
      } else {
        setPublishFeedback({
          ok: false,
          text: res.error || 'Не удалось отправить карточку',
        });
      }
    } finally {
      setIsSendingCardShare(false);
      window.setTimeout(() => {
        setPublishFeedback(null);
      }, 3500);
    }
  };

  const handleTogglePin = (opId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const updated = togglePinCompetitorOperator(opId);
    setOperators(updated);
  };

  const handleToggleHide = (opId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const updated = toggleHideCompetitorOperator(opId);
    setOperators(updated);
    if (selectedId === opId) {
      persistSelection(null);
    }
  };

  // Свободное перетаскивание круглого логотипа для обмена местами
  const handleLogoPointerDown = (opId: string, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button[data-logo-action="true"]')) return;

    const ownerDoc = e.currentTarget.ownerDocument;
    const ownerWin = ownerDoc.defaultView || window;

    dragLogoMetaRef.current = {
      id: opId,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      overId: opId,
    };

    const onMove = (ev: PointerEvent) => {
      const meta = dragLogoMetaRef.current;
      if (!meta) return;
      const dist = Math.hypot(ev.clientX - meta.startX, ev.clientY - meta.startY);
      if (!meta.moved && dist > 6) {
        meta.moved = true;
        setDraggingLogoId(meta.id);
      }
      if (meta.moved) {
        setDragPointerPos({ x: ev.clientX, y: ev.clientY });
        const hit = ownerDoc.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null;
        const slotEl = hit?.closest('[data-competitor-logo-id]') as HTMLElement | null;
        const targetId = slotEl?.dataset.competitorLogoId || null;
        if (targetId && targetId !== meta.overId) {
          meta.overId = targetId;
          setDragOverLogoId(targetId);
        } else if (!targetId) {
          meta.overId = null;
          setDragOverLogoId(null);
        }
      }
    };

    const onUp = () => {
      ownerWin.removeEventListener('pointermove', onMove);
      ownerWin.removeEventListener('pointerup', onUp);
      ownerWin.removeEventListener('pointercancel', onUp);

      const meta = dragLogoMetaRef.current;
      dragLogoMetaRef.current = null;
      if (meta?.moved) {
        suppressNextLogoClickRef.current = true;
        window.setTimeout(() => {
          suppressNextLogoClickRef.current = false;
        }, 80);
        if (meta.overId && meta.overId !== meta.id) {
          const updated = reorderCompetitorOperators(meta.id, meta.overId);
          setOperators(updated);
        }
      }
      setDraggingLogoId(null);
      setDragOverLogoId(null);
      setDragPointerPos(null);
    };

    ownerWin.addEventListener('pointermove', onMove);
    ownerWin.addEventListener('pointerup', onUp);
    ownerWin.addEventListener('pointercancel', onUp);
  };

  // Перетаскивание панели:
  // - В откреплённом режиме (Electron / Fallback Floating) перемещает окно в любую точку экрана
  // - В закреплённом режиме внутри программы позволяет перетянуть столбик к левому или правому краю (без лишней кнопки ⇄)
  const [dockDragPreviewX, setDockDragPreviewX] = useState<number | null>(null);

  const handleWindowDragStart = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, input, textarea, [data-competitor-logo-id]')) {
      return;
    }

    if (mode === 'docked') {
      e.preventDefault();
      const startX = e.clientX;
      let moved = false;

      const onMove = (ev: PointerEvent) => {
        if (!moved && Math.abs(ev.clientX - startX) > 8) {
          moved = true;
        }
        if (moved) {
          setDockDragPreviewX(ev.clientX);
        }
      };

      const onUp = (ev: PointerEvent) => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        setDockDragPreviewX(null);

        if (moved && onToggleSide) {
          const targetSide: CompetitorsDockSide =
            ev.clientX < window.innerWidth / 2 ? 'left' : 'right';
          if (targetSide !== side) {
            onToggleSide();
          }
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
      return;
    }

    if (mode === 'electron-detached') {
      const api = getElectronApi();
      const targetEl = e.currentTarget;
      const ownerWin = targetEl.ownerDocument.defaultView || window;
      e.preventDefault();
      try {
        targetEl.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      api?.overlayDragStart?.({ kind: 'competitors' });

      const onMove = () => {
        api?.overlayDragMove?.({ kind: 'competitors' });
      };
      const onUp = (ev: PointerEvent) => {
        try {
          targetEl.releasePointerCapture(ev.pointerId);
        } catch {
          // ignore
        }
        ownerWin.removeEventListener('pointermove', onMove);
        ownerWin.removeEventListener('pointerup', onUp);
        ownerWin.removeEventListener('pointercancel', onUp);
        api?.overlayDragEnd?.({ kind: 'competitors' });
      };
      ownerWin.addEventListener('pointermove', onMove);
      ownerWin.addEventListener('pointerup', onUp);
      ownerWin.addEventListener('pointercancel', onUp);
      return;
    }

    if (mode === 'floating-fallback') {
      e.preventDefault();
      fallbackDragRef.current = {
        active: true,
        startX: e.clientX,
        startY: e.clientY,
        origX: floatingPos.x,
        origY: floatingPos.y,
      };
      const onMove = (ev: PointerEvent) => {
        if (!fallbackDragRef.current.active) return;
        setFloatingPos({
          x: Math.max(8, Math.min(window.innerWidth - 96, fallbackDragRef.current.origX + (ev.clientX - fallbackDragRef.current.startX))),
          y: Math.max(76, Math.min(window.innerHeight - 120, fallbackDragRef.current.origY + (ev.clientY - fallbackDragRef.current.startY))),
        });
      };
      const onUp = () => {
        fallbackDragRef.current.active = false;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    }
  };

  const handleLogoClick = (opId: string) => {
    if (suppressNextLogoClickRef.current) return;
    // Повторный клик по активному логотипу сворачивает карточку условий (оставляя только столбик логотипов)
    persistSelection(selectedId === opId ? null : opId);
  };

  const handleLogoContextMenu = (
    opId: string,
    e: React.MouseEvent<HTMLElement>
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const ownerWin = e.currentTarget.ownerDocument?.defaultView || window;
    const menuW = 180;
    const menuH = 104;
    const x = Math.max(8, Math.min(e.clientX, (ownerWin.innerWidth || 800) - menuW - 8));
    const y = Math.max(8, Math.min(e.clientY, (ownerWin.innerHeight || 600) - menuH - 8));
    setCompetitorContextMenu({
      type: 'operator',
      operatorId: opId,
      x,
      y,
    });
  };

  const handleScreenshotContextMenu = (
    opId: string,
    imageId: string,
    e: React.MouseEvent<HTMLElement>
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const ownerWin = e.currentTarget.ownerDocument?.defaultView || window;
    const menuW = 168;
    const menuH = 100;
    const x = Math.max(8, Math.min(e.clientX, (ownerWin.innerWidth || 800) - menuW - 8));
    const y = Math.max(8, Math.min(e.clientY, (ownerWin.innerHeight || 600) - menuH - 8));
    setCompetitorContextMenu({
      type: 'screenshot',
      operatorId: opId,
      imageId,
      x,
      y,
    });
  };

  // Рендер круглого логотипа 48x48 px (на 10% меньше 54px, без лишних всплывающих кнопок поверх иконки; ПКМ — Закрепить/Скрыть)
  const renderCircularLogo = (op: CompetitorOperatorItem) => {
    const isSelected = activeOperator?.id === op.id;
    const isBeingDragged = draggingLogoId === op.id;
    const isDropTarget = dragOverLogoId === op.id && draggingLogoId !== null && draggingLogoId !== op.id;

    return (
      <div
        key={op.id}
        data-competitor-logo-id={op.id}
        onPointerDown={(e) => handleLogoPointerDown(op.id, e)}
        onClick={() => handleLogoClick(op.id)}
        onContextMenu={(e) => handleLogoContextMenu(op.id, e)}
        title={op.name}
        className={`relative shrink-0 w-12 h-12 rounded-full select-none cursor-grab active:cursor-grabbing transition-all duration-150 ${
          isBeingDragged
            ? 'opacity-35 scale-90'
            : isDropTarget
            ? 'scale-105 ring-2 ring-[#0077FF]'
            : isSelected
            ? 'ring-2 ring-[#FF0023] ring-offset-2 ring-offset-[#F4F5F7] shadow-md'
            : 'hover:scale-105 shadow-xs ring-1 ring-[#EBECEF]'
        }`}
      >
        <div className="w-full h-full rounded-full overflow-hidden bg-white flex items-center justify-center">
          <img
            src={op.logoSrc}
            alt={op.name}
            draggable={false}
            className="w-full h-full object-cover pointer-events-none"
          />
        </div>

        {/* Небольшая точка-индикатор, если оператор закреплён в начале списка */}
        {op.pinned && (
          <span
            title="Закреплён"
            className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#1D2023] border-2 border-white pointer-events-none"
          />
        )}
      </div>
    );
  };

  // Рендер карточки условий (скриншоты + текст описания) выбранного оператора
  const renderOperatorDetailsCard = (op: CompetitorOperatorItem) => {
    const screenshots = op.imageIds.map((id) => imagesMap[id]).filter(Boolean);

    return (
      <div className="bg-white border border-[#EBECEF] rounded-3xl shadow-mts-card flex flex-col overflow-hidden w-[316px] sm:w-[340px] max-h-[78vh]">
        {/* Шапка карточки выбранного оператора: название, кнопка «Поделиться» и крестик × */}
        <div className="px-4 py-3 border-b border-[#F1F3F5] flex items-center justify-between gap-2 shrink-0">
          <h3 className="text-base font-bold text-[#1D2023] font-mts-extended truncate">
            {op.name}
          </h3>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSelectedRecipient(null);
                setIsSharePickerOpen(true);
              }}
              title="Поделиться условиями с коллегой"
              className="h-7 px-2.5 rounded-full bg-[#F5F6F8] hover:bg-[#EAECEF] text-[#1D2023] text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
            >
              <Share2 className="w-3 h-3" />
              <span>Поделиться</span>
            </button>
            <button
              type="button"
              onClick={() => persistSelection(null)}
              title="Закрыть карточку условий"
              aria-label="Закрыть карточку"
              className="w-7 h-7 rounded-full bg-[#F5F6F8] hover:bg-[#EAECEF] text-[#1D2023] flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto">
          {/* Блок скриншотов с поддержкой прямого перетаскивания картинки (Drag & Drop) и Ctrl+V */}
          <div
            onDragOver={handleScreenshotDragOver}
            onDragEnter={handleScreenshotDragOver}
            onDragLeave={handleScreenshotDragLeave}
            onDrop={handleScreenshotDrop}
            className={`space-y-2 rounded-2xl transition-colors ${
              isDragOverScreenshots ? 'ring-2 ring-[#0077FF] bg-[#F2F7FF]/70 p-2 -m-2' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#626C77]">Скриншоты</span>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="text-xs font-bold text-[#0077FF] hover:text-[#0055CC] transition-colors cursor-pointer"
              >
                + Добавить скриншот
              </button>
            </div>

            {screenshots.length > 0 ? (
              <div className="grid grid-cols-2 gap-2">
                {screenshots.map((asset) => (
                  <div
                    key={asset.id}
                    onContextMenu={(e) => handleScreenshotContextMenu(op.id, asset.id, e)}
                    className="relative group rounded-2xl overflow-hidden border border-[#EBECEF] bg-[#F4F5F7] aspect-video"
                  >
                    <img
                      src={asset.dataUrl}
                      alt={op.name}
                      onClick={() => setLightboxAsset(asset)}
                      className="w-full h-full object-cover cursor-zoom-in transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  </div>
                ))}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={`w-full py-3.5 px-3 rounded-2xl border border-dashed text-xs transition-colors cursor-pointer text-center ${
                  isDragOverScreenshots
                    ? 'border-[#0077FF] bg-[#F2F7FF] text-[#0077FF] font-semibold'
                    : 'border-[#D5D8DD] hover:border-[#0077FF] bg-[#F4F5F7]/70 hover:bg-[#F2F7FF]/60 text-[#626C77]'
                }`}
              >
                {isDragOverScreenshots
                  ? 'Отпустите картинку здесь'
                  : 'Перетащите сюда или Ctrl+V'}
              </button>
            )}
          </div>

          {/* Блок текста описания условий */}
          <div className="space-y-2 pt-3 border-t border-[#F1F3F5]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#626C77]">Описание условий</span>
              <div className="flex items-center gap-2">
                {isSupervisorReader && (
                  <button
                    type="button"
                    disabled={isPublishingToNet}
                    onClick={handlePublishToNetwork}
                    className="text-xs font-bold text-[#0077FF] hover:text-[#0055CC] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isPublishingToNet ? 'Отправка...' : 'В сеть'}
                  </button>
                )}
                {!isEditingNotes && (
                  <button
                    type="button"
                    onClick={() => {
                      setNotesDraft(op.notesText || '');
                      setIsEditingNotes(true);
                    }}
                    className="h-7 px-3 rounded-full bg-[#F5F6F8] hover:bg-[#EAECEF] text-[#1D2023] text-xs font-bold border-0 transition-colors cursor-pointer"
                  >
                    Изменить
                  </button>
                )}
              </div>
            </div>

            {publishFeedback && (
              <div
                className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold ${
                  publishFeedback.ok
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-rose-50 text-[#E30613] border border-rose-200'
                }`}
              >
                {publishFeedback.text}
              </div>
            )}

            {isEditingNotes ? (
              <div className="space-y-2.5">
                <textarea
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  rows={4}
                  autoFocus
                  placeholder="Описание условий..."
                  className="w-full px-3 py-2.5 rounded-2xl bg-[#F2F3F7] focus:bg-white border border-[#D5D8DD] focus:border-[#0077FF] focus:ring-1 focus:ring-[#0077FF]/30 text-[13px] text-[#1D2023] placeholder:text-[#8C95A0] focus:outline-none transition-all resize-y"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditingNotes(false);
                      setNotesDraft(op.notesText || '');
                    }}
                    className="h-9 px-4 rounded-full bg-[#F5F6F8] hover:bg-[#EAECEF] text-[#1D2023] text-xs font-bold border-0 transition-colors cursor-pointer"
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveNotes}
                    className="h-9 px-5 rounded-full bg-[#FF0023] hover:bg-[#E30613] active:scale-[0.98] text-white text-xs font-bold shadow-sm shadow-[#FF0023]/20 transition-all cursor-pointer"
                  >
                    Сохранить
                  </button>
                </div>
              </div>
            ) : (
              <div
                onClick={() => {
                  setNotesDraft(op.notesText || '');
                  setIsEditingNotes(true);
                }}
                className="rounded-2xl bg-[#F4F5F7] px-3.5 py-2.5 text-[13px] text-[#1D2023] leading-relaxed whitespace-pre-wrap cursor-text min-h-[44px] flex items-center"
              >
                {op.notesText?.trim() ? (
                  <span>{op.notesText}</span>
                ) : (
                  <span className="text-[#626C77]">Добавить описание</span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  // Рендер скрытого логотипа внутри той же капсулы (в едином круглом стиле без дублирования иконки глаза и без выпирающего прямоугольника)
  const renderHiddenCircularLogo = (op: CompetitorOperatorItem) => (
    <button
      key={op.id}
      type="button"
      onClick={() => {
        const updated = toggleHideCompetitorOperator(op.id);
        setOperators(updated);
        if (updated.filter((x) => x.hidden).length === 0) {
          setShowHiddenDrawer(false);
        }
      }}
      onContextMenu={(e) => handleLogoContextMenu(op.id, e)}
      title={`Вернуть ${op.name}`}
      aria-label={`Вернуть ${op.name}`}
      className="relative group shrink-0 w-12 h-12 rounded-full overflow-hidden bg-white ring-1 ring-dashed ring-[#C4C9D0] opacity-45 grayscale hover:opacity-100 hover:grayscale-0 hover:scale-105 hover:ring-solid hover:ring-[#0077FF] transition-all duration-150 cursor-pointer"
    >
      <img
        src={op.logoSrc}
        alt={op.name}
        draggable={false}
        className="w-full h-full object-cover pointer-events-none"
      />
    </button>
  );

  const isDetachedMode = mode !== 'docked';
  const isDockedLeft = side === 'left';

  // Скрытые input загрузки/замены изображений + Контекстное меню ПКМ + Лайтбокс + Ghost при перетаскивании логотипа
  const renderSharedOverlays = () => (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleFileSelected}
        className="hidden"
      />

      <input
        ref={replaceFileInputRef}
        type="file"
        accept="image/*"
        onChange={handleReplaceFileSelected}
        className="hidden"
      />

      {competitorContextMenu && (() => {
        if (competitorContextMenu.type === 'operator') {
          const targetOp = operators.find((o) => o.id === competitorContextMenu.operatorId);
          if (!targetOp) return null;
          return (
            <div
              ref={contextMenuRef}
              style={{ left: `${competitorContextMenu.x}px`, top: `${competitorContextMenu.y}px` }}
              className="fixed z-[140] w-44 bg-white rounded-2xl border border-[#EBECEF] shadow-xl p-1.5 space-y-0.5 animate-in fade-in zoom-in-95 duration-100 font-mts-compact"
            >
              {!targetOp.hidden && (
                <button
                  type="button"
                  onClick={() => {
                    handleTogglePin(targetOp.id);
                    setCompetitorContextMenu(null);
                  }}
                  className="w-full px-3 py-2 rounded-xl text-left text-xs font-semibold text-[#1D2023] hover:bg-[#F5F6F8] flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  {targetOp.pinned ? (
                    <>
                      <PinOff className="w-3.5 h-3.5 text-[#626C77] shrink-0" />
                      <span>Открепить</span>
                    </>
                  ) : (
                    <>
                      <Pin className="w-3.5 h-3.5 text-[#626C77] shrink-0" />
                      <span>Закрепить</span>
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  const updated = toggleHideCompetitorOperator(targetOp.id);
                  setOperators(updated);
                  if (selectedId === targetOp.id) {
                    persistSelection(null);
                  }
                  if (updated.filter((x) => x.hidden).length === 0) {
                    setShowHiddenDrawer(false);
                  }
                  setCompetitorContextMenu(null);
                }}
                className="w-full px-3 py-2 rounded-xl text-left text-xs font-semibold text-[#1D2023] hover:bg-[#F5F6F8] flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                {targetOp.hidden ? (
                  <>
                    <Eye className="w-3.5 h-3.5 text-[#626C77] shrink-0" />
                    <span>Показать</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3.5 h-3.5 text-[#626C77] shrink-0" />
                    <span>Скрыть</span>
                  </>
                )}
              </button>
            </div>
          );
        }

        if (competitorContextMenu.type === 'screenshot') {
          const { operatorId, imageId } = competitorContextMenu;
          return (
            <div
              ref={contextMenuRef}
              style={{ left: `${competitorContextMenu.x}px`, top: `${competitorContextMenu.y}px` }}
              className="fixed z-[140] w-40 bg-white rounded-2xl border border-[#EBECEF] shadow-xl p-1.5 space-y-0.5 animate-in fade-in zoom-in-95 duration-100 font-mts-compact"
            >
              <button
                type="button"
                onClick={() => {
                  replaceTargetRef.current = { operatorId, imageId };
                  setCompetitorContextMenu(null);
                  replaceFileInputRef.current?.click();
                }}
                className="w-full px-3 py-2 rounded-xl text-left text-xs font-semibold text-[#1D2023] hover:bg-[#F5F6F8] flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#626C77] shrink-0" />
                <span>Заменить</span>
              </button>

              <div className="my-1 border-t border-[#F1F3F5]" />

              <button
                type="button"
                onClick={() => {
                  const updated = removeScreenshotFromCompetitor(operatorId, imageId);
                  setOperators(updated);
                  setCompetitorContextMenu(null);
                }}
                className="w-full px-3 py-2 rounded-xl text-left text-xs font-semibold text-[#E30613] hover:bg-red-50 flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5 text-[#E30613] shrink-0" />
                <span>Удалить</span>
              </button>
            </div>
          );
        }

        return null;
      })()}

      {draggingLogoId && dragPointerPos && (() => {
        const dragged = operators.find((o) => o.id === draggingLogoId);
        if (!dragged) return null;
        return (
          <div
            style={{
              left: `${dragPointerPos.x - 24}px`,
              top: `${dragPointerPos.y - 24}px`,
            }}
            className="fixed z-[120] w-12 h-12 rounded-full overflow-hidden bg-white ring-2 ring-[#0077FF] shadow-2xl pointer-events-none scale-105"
          >
            <img
              src={dragged.logoSrc}
              alt={dragged.name}
              className="w-full h-full object-cover"
            />
          </div>
        );
      })()}

      {lightboxAsset && (
        <div
          onClick={() => setLightboxAsset(null)}
          className="fixed inset-0 z-[130] bg-[#1D2023]/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-full max-h-full bg-white rounded-3xl p-2 shadow-2xl border border-[#EBECEF]"
          >
            <button
              type="button"
              onClick={() => setLightboxAsset(null)}
              aria-label="Закрыть просмотр"
              className="absolute top-3 right-3 w-8 h-8 rounded-full bg-white/95 hover:bg-[#F1F3F5] text-[#1D2023] shadow-md flex items-center justify-center cursor-pointer z-10"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={lightboxAsset.dataUrl}
              alt="Скриншот условий"
              className="max-w-[90vw] max-h-[82vh] rounded-2xl object-contain"
            />
          </div>
        </div>
      )}
      {isSharePickerOpen && activeOperator && (
        <div
          onClick={() => {
            setIsSharePickerOpen(false);
            setSelectedRecipient(null);
          }}
          className="fixed inset-0 z-[140] bg-black/30 backdrop-blur-[2px] flex items-center justify-center p-4 animate-in fade-in duration-150 font-mts-compact"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[420px] bg-white rounded-[28px] border border-[#EBECEF] shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-5 pt-4 pb-3.5 border-b border-[#F2F3F7] flex items-center justify-between gap-2">
              <h3 className="text-base font-black text-[#1D2023] font-mts-extended truncate">
                Поделиться: {activeOperator.name}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsSharePickerOpen(false);
                  setSelectedRecipient(null);
                }}
                aria-label="Закрыть окно отправки"
                className="w-8 h-8 rounded-full bg-[#F2F3F7] hover:bg-[#E5E7EB] text-[#1D2023] flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4 stroke-[1.75]" />
              </button>
            </div>

            <div className="p-4">
              <NetworkRecipientPicker
                sectionKey="competitors"
                selectedRecipientId={selectedRecipient?.id || ''}
                selectedGroupFilter={selectedRecipient?.group || 'all'}
                onSelect={(id, name, group) => setSelectedRecipient({ id, name, group })}
                allowBroadcastAll={isSupervisorReader}
                maxHeightClass="max-h-60"
              />
            </div>

            <div className="px-5 py-3.5 border-t border-[#F2F3F7] flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setIsSharePickerOpen(false);
                  setSelectedRecipient(null);
                }}
                className="flex-1 h-11 rounded-full bg-[#F5F6F8] hover:bg-[#EAECEF] text-[#1D2023] text-xs font-bold transition-colors cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={!selectedRecipient || isSendingCardShare}
                onClick={handleSendCardToColleague}
                className="flex-1 h-11 rounded-full bg-[#FF0023] hover:bg-[#E30613] disabled:opacity-45 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors shadow-sm cursor-pointer disabled:cursor-not-allowed"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isSendingCardShare ? 'Отправка...' : 'Отправить'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );

  // Единый чистый виджет: столбик круглых логотипов 48px + карточка выбранного оператора рядом
  const dockedPosClass =
    mode === 'docked'
      ? `fixed top-20 z-30 ${isDockedLeft ? 'left-3' : 'right-3'}`
      : mode === 'floating-fallback'
      ? 'fixed z-50'
      : 'relative';

  const cardOnLeftOfStrip = mode === 'docked' && !isDockedLeft;

  // Если высота окна не вмещает все открытые иконки по 48px в один столбик — адаптивно раскрываем в 2 колонки без скролла
  const totalDisplayedLogos =
    visibleOperators.length + (showHiddenDrawer ? hiddenOperators.length : 0);
  const availableForLogos = viewportHeight - (mode === 'docked' ? 175 : 110);
  const neededSingleColHeight = totalDisplayedLogos * 54;
  const useTwoColumns = totalDisplayedLogos > 5 && availableForLogos < neededSingleColHeight;

  return (
    <div
      ref={containerRef}
      style={
        mode === 'floating-fallback'
          ? { left: `${floatingPos.x}px`, top: `${floatingPos.y}px` }
          : mode === 'docked' && dockDragPreviewX !== null
          ? {
              left: `${Math.max(12, Math.min(window.innerWidth - 84, dockDragPreviewX - 32))}px`,
              right: 'auto',
            }
          : undefined
      }
      className={`${dockedPosClass} flex items-start gap-2.5 font-mts-text`}
    >
      {cardOnLeftOfStrip && activeOperator && (
        <div className="shrink-0">{renderOperatorDetailsCard(activeOperator)}</div>
      )}

      {/* Единая капсула логотипов (активные + скрытые внутри самой капсулы, карточка условий никогда не съезжает) */}
      <div className="bg-[#F4F5F7]/95 backdrop-blur-md border border-[#EBECEF] rounded-3xl p-2 shadow-mts-hover flex flex-col items-center gap-1.5 overflow-hidden shrink-0">
        {/* Верхняя плашка: перетаскивание (влево/вправо или по экрану) + 2 кнопки: За окно / Закрыть */}
        <div
          onPointerDown={handleWindowDragStart}
          title={
            isDetachedMode
              ? 'Потяните, чтобы переместить окно'
              : 'Потяните к левому или правому краю экрана, чтобы сменить сторону'
          }
          className="w-full flex items-center justify-between gap-1 px-0.5 pb-1.5 border-b border-[#EBECEF] cursor-move select-none"
        >
          {!isDetachedMode && onDetach ? (
            <button
              type="button"
              onClick={onDetach}
              title="Открепить и вынести за пределы программы (как Таймер или Кальку)"
              aria-label="Вынести за окно"
              className="w-6 h-6 rounded-full bg-white hover:bg-[#EAECEF] text-[#1D2023] flex items-center justify-center shadow-2xs transition-colors cursor-pointer"
            >
              <ExternalLink className="w-3 h-3" />
            </button>
          ) : isDetachedMode && onReattach ? (
            <button
              type="button"
              onClick={onReattach}
              title="Вернуть обратно в основное окно программы"
              aria-label="Вернуть в программу"
              className="w-6 h-6 rounded-full bg-white hover:bg-[#EAECEF] text-[#0077FF] flex items-center justify-center shadow-2xs transition-colors cursor-pointer"
            >
              <Minimize2 className="w-3 h-3" />
            </button>
          ) : null}

          <GripHorizontal className="w-3.5 h-3.5 text-[#8C95A0] pointer-events-none shrink-0" />

          <button
            type="button"
            onClick={onClose}
            title="Закрыть условия конкурентов"
            aria-label="Закрыть"
            className="w-6 h-6 rounded-full bg-white hover:bg-[#FEF2F2] text-[#626C77] hover:text-[#FF0032] flex items-center justify-center shadow-2xs transition-colors cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        </div>

        {/* Адаптивная сетка активных круглых логотипов 48x48 без скроллбара */}
        <div
          className={
            useTwoColumns
              ? 'grid grid-cols-2 gap-1.5 p-0.5'
              : 'flex flex-col items-center gap-1.5 p-0.5'
          }
        >
          {visibleOperators.map((op) => renderCircularLogo(op))}
        </div>

        {/* Скрытые операторы: раскрываются прямо внутри этой же капсулы круглыми приглушёнными логотипами */}
        {hiddenOperators.length > 0 && (
          <div className="w-full flex flex-col items-center gap-1.5 pt-1 border-t border-[#E2E5EB]">
            {showHiddenDrawer && (
              <div
                className={
                  useTwoColumns
                    ? 'grid grid-cols-2 gap-1.5 p-0.5'
                    : 'flex flex-col items-center gap-1.5 p-0.5'
                }
              >
                {hiddenOperators.map((op) => renderHiddenCircularLogo(op))}
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowHiddenDrawer((p) => !p)}
              title={
                showHiddenDrawer
                  ? 'Свернуть скрытых операторов'
                  : 'Показать скрытых операторов'
              }
              aria-label="Скрытые операторы"
              className={`h-6 px-2.5 rounded-full text-[11px] font-bold flex items-center justify-center gap-1 shadow-2xs transition-colors cursor-pointer shrink-0 ${
                showHiddenDrawer
                  ? 'bg-[#1D2023] text-white'
                  : 'bg-white hover:bg-[#EAECEF] text-[#626C77] hover:text-[#1D2023]'
              }`}
            >
              {showHiddenDrawer ? (
                <EyeOff className="w-3 h-3" />
              ) : (
                <Eye className="w-3 h-3" />
              )}
            </button>
          </div>
        )}
      </div>

      {!cardOnLeftOfStrip && activeOperator && (
        <div className="shrink-0">{renderOperatorDetailsCard(activeOperator)}</div>
      )}

      {renderSharedOverlays()}
    </div>
  );
};

// ══════════════════════════════════════════════════════════════════════════════
// ХОСТ ДЛЯ ОТДЕЛЬНОГО БЕЗРАМОЧНОГО ОКНА ELECTRON (?detachedWidget=competitors)
// ══════════════════════════════════════════════════════════════════════════════
export const DetachedCompetitorsHost: React.FC = () => {
  const [uiState, setUiState] = useState(() => loadCompetitorsUiState());

  useEffect(() => {
    document.title = 'Условия конкурентов';
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    document.body.style.margin = '0';
    document.body.style.padding = '4px';
    document.body.style.overflow = 'hidden';

    const syncFromStorage = () => {
      setUiState(loadCompetitorsUiState());
    };
    window.addEventListener('mts-competitors-updated', syncFromStorage);
    window.addEventListener('storage', syncFromStorage);

    const api = getElectronApi();
    const unsub = api?.onCompetitorsAction?.((payload) => {
      if (payload?.type === 'state-updated') {
        syncFromStorage();
      }
    });

    return () => {
      window.removeEventListener('mts-competitors-updated', syncFromStorage);
      window.removeEventListener('storage', syncFromStorage);
      if (unsub) unsub();
    };
  }, []);

  const api = getElectronApi();

  return (
    <div className="inline-block">
      <CompetitorsSurface
        mode="electron-detached"
        side={uiState.side}
        isCollapsed={uiState.isCollapsed}
        onToggleCollapsed={() => {
          const cur = loadCompetitorsUiState();
          const next = {
            ...cur,
            isCollapsed: !cur.isCollapsed,
            selectedOperatorId: !cur.isCollapsed ? null : cur.selectedOperatorId,
          };
          saveCompetitorsUiState(next);
          setUiState(next);
        }}
        onReattach={() => {
          api?.competitorsSendAction?.({ type: 'reattach', action: 'reattach' });
        }}
        onClose={() => {
          api?.competitorsSendAction?.({ type: 'close', action: 'close' });
        }}
      />
    </div>
  );
};

// ══════════════════════════════════════════════════════════════════════════════
// ОСНОВНОЙ ЭКСПОРТ ДЛЯ РАБОЧЕГО ОКНА ПРОГРАММЫ (ЗАКРЕПЛЕНА / СВЁРНУТА / ОТКРЕПЛЕНА)
// ══════════════════════════════════════════════════════════════════════════════
export const MnpCompetitorsSidePanel: React.FC<MnpCompetitorsSidePanelProps> = ({
  isOpen,
  onClose,
  side,
  onToggleSide,
  isCollapsed,
  onToggleCollapsed,
  isDetached,
  onChangeDetached,
  isSupervisorReader,
}) => {
  const [detachedSlot, setDetachedSlot] = useState<DetachedSlotHandle | null>(null);
  const [floatingFallbackActive, setFloatingFallbackActive] = useState(false);

  const api = getElectronApi();
  const hasNativeElectronOverlay = Boolean(api?.hasExternalOverlays && api?.competitorsSyncWindow);

  // Для браузерной версии: управление Document Picture-in-Picture окном при откреплении
  useEffect(() => {
    if (hasNativeElectronOverlay) return;
    if (!isOpen || !isDetached) {
      releaseDetachedWidgetSlot('competitors');
      setDetachedSlot(null);
      setFloatingFallbackActive(false);
      return;
    }

    let cancelled = false;
    (async () => {
      if (isDocumentPipSupported()) {
        const slot = await acquireDetachedWidgetSlot({
          slotId: 'competitors',
          initialWidth: isCollapsed ? 96 : 396,
          initialHeight: isCollapsed ? 660 : 640,
          onClosed: () => {
            if (!cancelled) {
              setDetachedSlot(null);
              onChangeDetached(false);
            }
          },
        });
        if (!cancelled) {
          if (slot) {
            setDetachedSlot(slot);
            setFloatingFallbackActive(false);
          } else {
            setFloatingFallbackActive(true);
          }
        }
      } else {
        setFloatingFallbackActive(true);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasNativeElectronOverlay, isOpen, isDetached, onChangeDetached]);

  useEffect(() => {
    return () => {
      releaseDetachedWidgetSlot('competitors');
    };
  }, []);

  if (!isOpen) return null;

  // Если работает нативное выносное окно Electron — не дублируем панель в главном окне
  if (isDetached && hasNativeElectronOverlay) {
    return null;
  }

  // Если в браузере открыто окно Document Picture-in-Picture — рендерим внутрь него через Portal
  if (isDetached && detachedSlot && !detachedSlot.win.closed) {
    return createPortal(
      <CompetitorsSurface
        mode="pip"
        side={side}
        isCollapsed={isCollapsed}
        isSupervisorReader={isSupervisorReader}
        onToggleCollapsed={onToggleCollapsed}
        onReattach={() => {
          releaseDetachedWidgetSlot('competitors');
          setDetachedSlot(null);
          onChangeDetached(false);
        }}
        onClose={() => {
          releaseDetachedWidgetSlot('competitors');
          setDetachedSlot(null);
          onChangeDetached(false);
          onClose();
        }}
      />,
      detachedSlot.container
    );
  }

  // Если в браузере/iframe PiP заблокирован — свободное плавающее окно без привязки к краям
  if (isDetached && floatingFallbackActive) {
    return (
      <CompetitorsSurface
        mode="floating-fallback"
        side={side}
        isCollapsed={isCollapsed}
        isSupervisorReader={isSupervisorReader}
        onToggleCollapsed={onToggleCollapsed}
        onReattach={() => {
          setFloatingFallbackActive(false);
          onChangeDetached(false);
        }}
        onClose={() => {
          setFloatingFallbackActive(false);
          onChangeDetached(false);
          onClose();
        }}
      />
    );
  }

  // Стандартный режим в главном окне: закреплено у левой или правой стороны (развёрнуто или свёрнуто к логотипам)
  return (
    <CompetitorsSurface
      mode="docked"
      side={side}
      isCollapsed={isCollapsed}
      isSupervisorReader={isSupervisorReader}
      onToggleSide={onToggleSide}
      onToggleCollapsed={onToggleCollapsed}
      onDetach={() => onChangeDetached(true)}
      onClose={onClose}
    />
  );
};
