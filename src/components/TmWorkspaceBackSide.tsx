import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Plus, Trash2, Share2, X, Pencil } from 'lucide-react';
import { SupervisorAccount } from './SupervisorAccessModal';
import {
  loadUrmSyncConfig,
  getDirectoryHandleFromIdb,
  resolveAccountRole,
  isSupervisorRole,
} from '../utils/urmStatSync';
import { NetworkRecipientPicker } from './NetworkRecipientPicker';

interface TmRecipientSelection {
  id: string;
  name: string;
  group: string;
}

export interface TmWorkspaceBackSideProps {
  isFlippedActive: boolean;
  onFlipBackToMnp: () => void;
  activeAccount: SupervisorAccount | null;
  isSupervisorReader?: boolean;
}

export interface ScriptSkeletonItem {
  id: string;
  title: string;
  content: string;
  updatedAt?: number;
  sharedFrom?: string;
}

interface SharedScriptNetworkPacket {
  packetId: string;
  scriptId: string;
  title: string;
  content: string;
  senderName: string;
  targetGroup: string; // 'all' или название подгруппы (РГ/ВС)
  targetOperatorId: string; // 'all' или ID/имя сотрудника
  targetOperatorName: string; // 'Все сотрудники' или ФИО сотрудника
  timestamp: number;
}

const STORAGE_TM_SCRIPTS_KEY = 'mts_tm_skeleton_scripts_v1';
const STORAGE_TM_SHARED_FEED_KEY = 'mts_tm_shared_scripts_feed_v1';
const STORAGE_TM_PROCESSED_PACKETS_KEY = 'mts_tm_processed_script_packets_v1';
const NETWORK_SHARED_SCRIPT_PREFIX = 'stat_tm_share_';
const NETWORK_SHARED_SCRIPT_EXT = '.mtsstat';
const TRANSIT_PACKET_TTL_MS = 24 * 60 * 60 * 1000;

const INITIAL_SKELETON_SCRIPTS: ScriptSkeletonItem[] = [
  { id: 'script-1', title: 'Скрипт 1', content: '' },
  { id: 'script-2', title: 'Скрипт 2', content: '' },
  { id: 'script-3', title: 'Скрипт 3', content: '' },
  { id: 'script-4', title: 'Скрипт 4', content: '' },
  { id: 'script-5', title: 'Скрипт 5', content: '' },
];


function loadSavedScripts(): ScriptSkeletonItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_TM_SCRIPTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => ({
          id: typeof item?.id === 'string' && item.id ? item.id : `script-${Date.now()}`,
          title: typeof item?.title === 'string' ? item.title : 'Без названия',
          content: typeof item?.content === 'string' ? item.content : '',
          updatedAt: typeof item?.updatedAt === 'number' ? item.updatedAt : undefined,
          sharedFrom: typeof item?.sharedFrom === 'string' ? item.sharedFrom : undefined,
        }));
      }
    }
  } catch {
    // ignore
  }
  return INITIAL_SKELETON_SCRIPTS;
}

function saveScriptsToStorage(list: ScriptSkeletonItem[]) {
  try {
    localStorage.setItem(STORAGE_TM_SCRIPTS_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

function loadProcessedPacketIds(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_TM_PROCESSED_PACKETS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch {
    // ignore
  }
  return new Set();
}

function saveProcessedPacketIds(ids: Set<string>) {
  try {
    localStorage.setItem(
      STORAGE_TM_PROCESSED_PACKETS_KEY,
      JSON.stringify(Array.from(ids).slice(-200))
    );
  } catch {
    // ignore
  }
}

function dispatchScriptSharedToast(params: {
  scriptTitle: string;
  senderName: string;
  targetDescription: string;
  isIncoming: boolean;
  isUpdate?: boolean;
}) {
  if (typeof window === 'undefined') return;
  window.setTimeout(() => {
    window.dispatchEvent(
      new CustomEvent('mts-inapp-toast', {
        detail: {
          id: `tm_script_share_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          kind: params.isIncoming ? 'tm_scripts_sync' : 'info',
          phone: `«${params.scriptTitle}»`,
          badgeText: 'Скрипты ТМ',
          title: params.isIncoming
            ? params.isUpdate
              ? 'Обновлён скрипт'
              : 'Новый скрипт добавлен'
            : 'Скрипт отправлен в локальную сеть',
          subtitle: `От: ${params.senderName} → ${params.targetDescription}`,
          timestamp: Date.now(),
        },
      })
    );
  }, 0);
}

interface ElectronNetFileItem {
  fileName?: string;
  name?: string;
  content: string;
  mtimeMs?: number;
}

interface ElectronNetBridge {
  urmSyncWrite?: (
    folderPath: string,
    fileName: string,
    content: string
  ) => Promise<{ ok: boolean; error?: string }>;
  urmSyncReadAll?: (
    folderPath: string
  ) => Promise<{ ok: boolean; files?: ElectronNetFileItem[]; error?: string }>;
  urmSyncDelete?: (
    folderPath: string,
    fileName: string
  ) => Promise<{ ok: boolean; error?: string }>;
}

function getElectronNetBridge(): ElectronNetBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { electronAPI?: ElectronNetBridge }).electronAPI;
}

async function ensureFolderPermission(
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

export const TmWorkspaceBackSide: React.FC<TmWorkspaceBackSideProps> = ({
  activeAccount,
  isSupervisorReader: isSupervisorReaderProp,
}) => {
  const [urmSupervisorFlag, setUrmSupervisorFlag] = useState<boolean>(
    () => loadUrmSyncConfig().isSupervisorReader === true
  );
  const effectiveIsSupervisor =
    isSupervisorReaderProp !== undefined
      ? isSupervisorReaderProp
      : activeAccount
      ? isSupervisorRole(resolveAccountRole(activeAccount))
      : urmSupervisorFlag;

  const [scripts, setScripts] = useState<ScriptSkeletonItem[]>(() => loadSavedScripts());
  const [activeScriptId, setActiveScriptId] = useState<string>(() => {
    const initial = loadSavedScripts();
    return initial[0]?.id || '';
  });

  // Точечное переименование конкретного скрипта (вызывается из контекстного меню ПКМ -> Редактировать)
  const [editingScriptId, setEditingScriptId] = useState<string | null>(null);
  const [editingTitleDraft, setEditingTitleDraft] = useState<string>('');

  // Контекстное меню по правому клику мыши (ПКМ) на скрипт
  const [contextMenu, setContextMenu] = useState<{
    scriptId: string;
    x: number;
    y: number;
  } | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);

  // Модальное окно «Поделиться скриптом» (удобный выбор получателя с Избранным и подгруппами РГ/ВС)
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [shareTargetScriptId, setShareTargetScriptId] = useState<string | null>(null);
  const [selectedRecipient, setSelectedRecipient] = useState<TmRecipientSelection>(() =>
    effectiveIsSupervisor
      ? { id: 'all', name: 'Всем сотрудникам', group: 'all' }
      : { id: '', name: '', group: 'all' }
  );

  const broadcastRef = useRef<BroadcastChannel | null>(null);
  const scriptsRef = useRef<ScriptSkeletonItem[]>(scripts);
  const isPollingRef = useRef(false);

  const activeScript = scripts.find((s) => s.id === activeScriptId) || scripts[0] || null;
  const scriptToShare =
    scripts.find((s) => s.id === shareTargetScriptId) || activeScript || null;

  useEffect(() => {
    scriptsRef.current = scripts;
  }, [scripts]);

  useEffect(() => {
    const handleSyncRole = () => {
      setUrmSupervisorFlag(loadUrmSyncConfig().isSupervisorReader === true);
    };
    window.addEventListener('mts-org-config-updated', handleSyncRole);
    window.addEventListener('mts-urm-sync-config-changed', handleSyncRole);
    window.addEventListener('storage', handleSyncRole);
    return () => {
      window.removeEventListener('mts-org-config-updated', handleSyncRole);
      window.removeEventListener('mts-urm-sync-config-changed', handleSyncRole);
      window.removeEventListener('storage', handleSyncRole);
    };
  }, []);

  useEffect(() => {
    if (!effectiveIsSupervisor && selectedRecipient.id === 'all') {
      setSelectedRecipient({ id: '', name: '', group: 'all' });
    }
  }, [effectiveIsSupervisor, selectedRecipient.id]);

  useEffect(() => {
    if (!contextMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [contextMenu]);

  const getCurrentUserIdentity = useCallback(() => {
    const cfg = loadUrmSyncConfig();
    const displayName =
      activeAccount?.fullName?.trim() ||
      activeAccount?.login?.trim() ||
      cfg.operatorName?.trim() ||
      cfg.groupLeaderName?.trim() ||
      'Сотрудник';
    const operatorId = activeAccount?.login?.trim() || cfg.operatorId?.trim() || '';
    const groupLeaderName =
      activeAccount?.groupLeaderName?.trim() || cfg.groupLeaderName?.trim() || '';
    return { displayName, operatorId, groupLeaderName };
  }, [activeAccount]);

  const updateScriptsList = useCallback(
    (updater: (prev: ScriptSkeletonItem[]) => ScriptSkeletonItem[]) => {
      const next = updater(scriptsRef.current);
      scriptsRef.current = next;
      saveScriptsToStorage(next);
      setScripts(next);
    },
    []
  );


  // Приём входящего скрипта из локальной сети: добавление или обновление существующего по scriptId
  const applyIncomingSharedPacket = useCallback(
    (
      packet: SharedScriptNetworkPacket,
      isLocalSenderEcho = false
    ): { applied: boolean; shouldDeleteTransit: boolean } => {
      if (!packet || !packet.packetId || !packet.title) {
        return { applied: false, shouldDeleteTransit: false };
      }
      const processed = loadProcessedPacketIds();
      if (processed.has(packet.packetId)) {
        return { applied: false, shouldDeleteTransit: false };
      }

      const me = getCurrentUserIdentity();
      const myNameLower = me.displayName.toLowerCase();
      const myIdLower = me.operatorId.toLowerCase();
      const myGroupLower = me.groupLeaderName.toLowerCase();

      const matchesGroup =
        !packet.targetGroup ||
        packet.targetGroup === 'all' ||
        (myGroupLower && packet.targetGroup.toLowerCase() === myGroupLower) ||
        (myNameLower && packet.targetGroup.toLowerCase() === myNameLower);

      const matchesPerson =
        !packet.targetOperatorId ||
        packet.targetOperatorId === 'all' ||
        (myIdLower && packet.targetOperatorId.toLowerCase() === myIdLower) ||
        (myNameLower &&
          (packet.targetOperatorName || '').trim().toLowerCase() === myNameLower);

      if ((!matchesGroup || !matchesPerson) && !isLocalSenderEcho) {
        return { applied: false, shouldDeleteTransit: false };
      }

      processed.add(packet.packetId);
      saveProcessedPacketIds(processed);

      let isUpdate = false;
      if (!isLocalSenderEcho) {
        const currentList = scriptsRef.current;
        const targetId = packet.scriptId || `shared-${packet.packetId}`;
        const existingIndex = currentList.findIndex((s) => s.id === targetId);
        isUpdate = existingIndex !== -1;

        const nextContent = typeof packet.content === 'string' ? packet.content : '';
        const nextTitle = packet.title.trim() || 'Скрипт';
        const nextUpdatedAt = packet.timestamp || Date.now();

        if (isUpdate) {
          updateScriptsList((prev) =>
            prev.map((item) =>
              item.id === targetId
                ? {
                    ...item,
                    title: nextTitle,
                    content: nextContent,
                    updatedAt: nextUpdatedAt,
                    sharedFrom: packet.senderName,
                  }
                : item
            )
          );
        } else {
          const newItem: ScriptSkeletonItem = {
            id: targetId,
            title: nextTitle,
            content: nextContent,
            updatedAt: nextUpdatedAt,
            sharedFrom: packet.senderName,
          };
          if (currentList.length === 0) {
            setActiveScriptId(newItem.id);
          }
          updateScriptsList((prev) => [...prev, newItem]);
        }
      }

      const targetDescription =
        packet.targetOperatorId !== 'all' && packet.targetOperatorName
          ? packet.targetOperatorName
          : packet.targetGroup !== 'all'
          ? `Подгруппа: ${packet.targetGroup}`
          : 'Все подгруппы · Все сотрудники';

      dispatchScriptSharedToast({
        scriptTitle: packet.title,
        senderName: packet.senderName,
        targetDescription,
        isIncoming: !isLocalSenderEcho,
        isUpdate,
      });

      const isSingleRecipient =
        Boolean(packet.targetOperatorId) && packet.targetOperatorId !== 'all';
      return {
        applied: true,
        shouldDeleteTransit: !isLocalSenderEcho && isSingleRecipient,
      };
    },
    [getCurrentUserIdentity, updateScriptsList]
  );

  // Синхронизация пакетов скриптов по локальной сети (File System Access API -> Electron IPC)
  useEffect(() => {
    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel('mts_tm_scripts_lan_v1');
      broadcastRef.current = bc;
      bc.onmessage = (ev) => {
        if (ev.data?.type === 'tm_script_shared' && ev.data?.packet) {
          applyIncomingSharedPacket(ev.data.packet, false);
        }
      };
    }

    const handleStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_TM_SHARED_FEED_KEY && e.newValue) {
        try {
          const feed = JSON.parse(e.newValue) as SharedScriptNetworkPacket[];
          if (Array.isArray(feed) && feed.length > 0) {
            applyIncomingSharedPacket(feed[feed.length - 1], false);
          }
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('storage', handleStorage);

    const pollNetworkFolder = async () => {
      if (isPollingRef.current) return;
      isPollingRef.current = true;
      try {
        const now = Date.now();
        // 1. Сначала пробуем подключенную через Проводник Windows папку (File System Access API)
        const dirHandle = await getDirectoryHandleFromIdb();
        if (dirHandle && (await ensureFolderPermission(dirHandle, 'read', false))) {
          const collectedPackets: {
            fileName: string;
            packet: SharedScriptNetworkPacket;
          }[] = [];

          const iter = (
            dirHandle as unknown as { values: () => AsyncIterable<FileSystemHandle> }
          ).values();
          for await (const entry of iter) {
            if (entry.kind === 'file' && entry.name.startsWith(NETWORK_SHARED_SCRIPT_PREFIX)) {
              try {
                const file = await (entry as FileSystemFileHandle).getFile();
                const text = await file.text();
                const parsed = JSON.parse(text) as SharedScriptNetworkPacket;
                if (parsed && parsed.packetId) {
                  collectedPackets.push({ fileName: entry.name, packet: parsed });
                }
              } catch {
                // файл может быть ещё в процессе записи
              }
            }
          }

          collectedPackets.sort((a, b) => (a.packet.timestamp || 0) - (b.packet.timestamp || 0));
          for (const item of collectedPackets) {
            const outcome = applyIncomingSharedPacket(item.packet, false);
            const isExpired = now - (item.packet.timestamp || 0) > TRANSIT_PACKET_TTL_MS;
            if (outcome.shouldDeleteTransit || isExpired) {
              try {
                if (await ensureFolderPermission(dirHandle, 'readwrite', false)) {
                  const remover = dirHandle as unknown as {
                    removeEntry?: (name: string) => Promise<void>;
                  };
                  if (typeof remover.removeEntry === 'function') {
                    await remover.removeEntry(item.fileName);
                  }
                }
              } catch {
                // ignore cleanup errors
              }
            }
          }
          return;
        }

        // 2. Если ручки папки нет — читаем через Electron IPC по networkFolderPath
        const cfg = loadUrmSyncConfig();
        const api = getElectronNetBridge();
        const folderPath = cfg.networkFolderPath?.trim();
        if (!api?.urmSyncReadAll || !folderPath) return;

        const res = await api.urmSyncReadAll(folderPath);
        if (res.ok && Array.isArray(res.files)) {
          const shareFiles = res.files.filter((f) => {
            const fName = f.fileName || f.name || '';
            return fName.startsWith(NETWORK_SHARED_SCRIPT_PREFIX);
          });

          const parsedList: {
            fileName: string;
            packet: SharedScriptNetworkPacket;
          }[] = [];

          for (const fileItem of shareFiles) {
            const fName = fileItem.fileName || fileItem.name || '';
            if (!fileItem.content) continue;
            try {
              const pkt = JSON.parse(fileItem.content) as SharedScriptNetworkPacket;
              if (pkt && pkt.packetId) {
                parsedList.push({ fileName: fName, packet: pkt });
              }
            } catch {
              // ignore malformed packet
            }
          }

          parsedList.sort((a, b) => (a.packet.timestamp || 0) - (b.packet.timestamp || 0));
          for (const item of parsedList) {
            const outcome = applyIncomingSharedPacket(item.packet, false);
            const isExpired = now - (item.packet.timestamp || 0) > TRANSIT_PACKET_TTL_MS;
            if ((outcome.shouldDeleteTransit || isExpired) && api.urmSyncDelete) {
              await api.urmSyncDelete(folderPath, item.fileName);
            }
          }
        }
      } catch {
        // ignore
      } finally {
        isPollingRef.current = false;
      }
    };

    pollNetworkFolder();
    const intervalId = window.setInterval(pollNetworkFolder, 6000);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.clearInterval(intervalId);
      broadcastRef.current?.close();
    };
  }, [applyIncomingSharedPacket]);

  // Добавление нового скрипта
  const handleAddScriptSlot = () => {
    const nextNum = scripts.length + 1;
    const newItem: ScriptSkeletonItem = {
      id: `script-${Date.now()}`,
      title: `Скрипт ${nextNum}`,
      content: '',
      updatedAt: Date.now(),
    };
    updateScriptsList((prev) => [...prev, newItem]);
    setActiveScriptId(newItem.id);
  };

  // Сохранение переименования скрипта
  const handleCommitRenameScript = (id: string) => {
    const trimmed = editingTitleDraft.trim();
    if (trimmed) {
      updateScriptsList((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, title: trimmed, updatedAt: Date.now() } : item
        )
      );
    }
    setEditingScriptId(null);
    setEditingTitleDraft('');
  };

  // Автосохранение текста скрипта в localStorage
  const handleUpdateScriptContent = (id: string, nextContent: string) => {
    updateScriptsList((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, content: nextContent, updatedAt: Date.now() } : item
      )
    );
  };

  // Удаление скрипта (разрешено удалять вплоть до пустого списка)
  const handleDeleteScript = (id: string) => {
    updateScriptsList((prev) => {
      const filtered = prev.filter((item) => item.id !== id);
      if (activeScriptId === id) {
        setActiveScriptId(filtered[0]?.id || '');
      }
      return filtered;
    });
    if (editingScriptId === id) {
      setEditingScriptId(null);
    }
  };

  // Открытие контекстного меню по правому клику мыши (ПКМ) на скрипт
  const handleScriptContextMenu = (
    e: React.MouseEvent<HTMLButtonElement>,
    script: ScriptSkeletonItem
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setActiveScriptId(script.id);
    const menuWidth = 188;
    const menuHeight = 132;
    const x = Math.min(e.clientX, window.innerWidth - menuWidth - 12);
    const y = Math.min(e.clientY, window.innerHeight - menuHeight - 12);
    setContextMenu({
      scriptId: script.id,
      x: Math.max(12, x),
      y: Math.max(12, y),
    });
  };

  // Отправка выбранного скрипта выбранному получателю / подгруппе / всей группе
  const handleSendScriptToNetwork = async () => {
    if (!scriptToShare || !selectedRecipient.id) return;
    if (selectedRecipient.id === 'all' && !effectiveIsSupervisor) {
      setSelectedRecipient({ id: '', name: '', group: 'all' });
      return;
    }
    const { displayName: senderName } = getCurrentUserIdentity();

    const packet: SharedScriptNetworkPacket = {
      packetId: `pkt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      scriptId: scriptToShare.id,
      title: scriptToShare.title.trim() || 'Скрипт',
      content: scriptToShare.content || '',
      senderName,
      targetGroup: selectedRecipient.group || 'all',
      targetOperatorId: selectedRecipient.id || 'all',
      targetOperatorName: selectedRecipient.name || 'Все сотрудники',
      timestamp: Date.now(),
    };

    try {
      const raw = localStorage.getItem(STORAGE_TM_SHARED_FEED_KEY);
      const prevFeed: SharedScriptNetworkPacket[] = raw ? JSON.parse(raw) : [];
      const nextFeed = [...(Array.isArray(prevFeed) ? prevFeed : []), packet].slice(-50);
      localStorage.setItem(STORAGE_TM_SHARED_FEED_KEY, JSON.stringify(nextFeed));
      broadcastRef.current?.postMessage({ type: 'tm_script_shared', packet });

      const shareFileName = `${NETWORK_SHARED_SCRIPT_PREFIX}${packet.packetId}${NETWORK_SHARED_SCRIPT_EXT}`;
      const serialized = JSON.stringify(packet);
      let written = false;

      // 1. Сначала пробуем File System Access API (подключённая через Проводник папка)
      const dirHandle = await getDirectoryHandleFromIdb();
      if (dirHandle && (await ensureFolderPermission(dirHandle, 'readwrite', true))) {
        try {
          const fh = await dirHandle.getFileHandle(shareFileName, { create: true });
          const writable = await fh.createWritable();
          await writable.write(serialized);
          await writable.close();
          written = true;
        } catch {
          written = false;
        }
      }

      // 2. Фоллбэк: прямой путь через Electron IPC
      if (!written) {
        const cfg = loadUrmSyncConfig();
        const api = getElectronNetBridge();
        if (api?.urmSyncWrite && cfg.networkFolderPath?.trim()) {
          await api.urmSyncWrite(cfg.networkFolderPath.trim(), shareFileName, serialized);
        }
      }
    } catch {
      // ignore
    }

    applyIncomingSharedPacket(packet, true);
    setIsShareModalOpen(false);
  };

  return (
    <div className="w-full h-[calc(100vh-4.5rem)] bg-[#F4F5F7] p-3 sm:p-4 flex gap-3 sm:gap-4 overflow-hidden font-mts-text">
      {/* Левая колонка: только заголовок «Скрипты» и круглая кнопка «+» справа, все действия — по ПКМ */}
      <aside className="w-64 sm:w-72 shrink-0 h-full bg-white border border-[#EBECEF] rounded-3xl p-4 shadow-mts-card flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#F1F3F5] shrink-0">
          <h2 className="text-base font-bold text-[#1D2023] font-mts-extended truncate">
            Скрипты
          </h2>
          <button
            type="button"
            onClick={handleAddScriptSlot}
            title="Добавить скрипт"
            aria-label="Добавить скрипт"
            className="w-8 h-8 rounded-full bg-[#F5F6F8] hover:bg-[#EAECEF] text-[#1D2023] flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4 stroke-[2]" />
          </button>
        </div>

        {/* Вертикальный список скриптов либо кнопка посередине столбика, когда скриптов нет */}
        {scripts.length === 0 ? (
          <div className="flex-1 flex items-center justify-center p-4">
            <button
              type="button"
              onClick={handleAddScriptSlot}
              className="h-10 px-4 rounded-full bg-[#F5F6F8] hover:bg-[#EAECEF] text-[#1D2023] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4 stroke-[2]" />
              <span>Добавить скрипт</span>
            </button>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto pt-3 space-y-1.5">
            {scripts.map((item) => {
              const isActive = item.id === activeScript?.id;
              const isEditingThis = editingScriptId === item.id;

              if (isEditingThis) {
                return (
                  <div key={item.id} className="flex items-center">
                    <input
                      type="text"
                      value={editingTitleDraft}
                      autoFocus
                      onChange={(e) => setEditingTitleDraft(e.target.value)}
                      onBlur={() => handleCommitRenameScript(item.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleCommitRenameScript(item.id);
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          setEditingScriptId(null);
                          setEditingTitleDraft('');
                        }
                      }}
                      placeholder="Название скрипта"
                      className="w-full h-10 px-3.5 rounded-2xl bg-[#F2F3F7] focus:bg-white border border-[#0077FF] ring-1 ring-[#0077FF]/30 text-sm font-semibold text-[#1D2023] focus:outline-none transition-all"
                    />
                  </div>
                );
              }

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveScriptId(item.id)}
                  onContextMenu={(e) => handleScriptContextMenu(e, item)}
                  className={`w-full h-10 px-3.5 rounded-2xl text-left text-sm transition-all cursor-pointer flex items-center justify-between gap-2 select-none ${
                    isActive
                      ? 'bg-[#1D2023] text-white font-bold shadow-xs'
                      : 'bg-[#F4F5F7] hover:bg-[#EAECEF] text-[#1D2023] font-semibold'
                  }`}
                >
                  <span className="truncate">{item.title || 'Без названия'}</span>
                </button>
              );
            })}
          </div>
        )}
      </aside>

      {/* Основная рабочая область во весь экран: единое полотно, где весь текст скрипта виден сразу целиком без кликов по этапам */}
      <section className="flex-1 h-full bg-white border border-[#EBECEF] rounded-3xl shadow-mts-card flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#F1F3F5] flex items-center justify-between shrink-0">
          <h2 className="text-base font-bold text-[#1D2023] font-mts-extended truncate">
            {activeScript ? activeScript.title || 'Без названия' : 'Скрипты'}
          </h2>
        </div>

        <div className="flex-1 p-5 flex flex-col overflow-hidden">
          {activeScript ? (
            <textarea
              value={activeScript.content}
              onChange={(e) => handleUpdateScriptContent(activeScript.id, e.target.value)}
              placeholder="Введите текст скрипта..."
              aria-label="Текст скрипта"
              className="w-full h-full flex-1 resize-none rounded-2xl bg-[#F8F9FB] focus:bg-white border border-[#EBECEF] focus:border-[#0077FF] focus:ring-1 focus:ring-[#0077FF]/30 p-4 sm:p-5 text-sm leading-relaxed text-[#1D2023] placeholder:text-[#8C95A0] focus:outline-none transition-all"
            />
          ) : (
            <div className="w-full h-full rounded-2xl bg-[#F8F9FB] border border-[#EBECEF] flex items-center justify-center p-6 text-sm text-[#626C77]">
              Выберите или добавьте скрипт слева
            </div>
          )}
        </div>
      </section>

      {/* Контекстное меню по правому клику мыши (ПКМ) на скрипт: Редактировать / Поделиться / Удалить */}
      {contextMenu && (() => {
        const targetScript = scripts.find((s) => s.id === contextMenu.scriptId);
        if (!targetScript) return null;
        return (
          <div
            ref={contextMenuRef}
            style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
            className="fixed z-50 w-44 bg-white rounded-2xl border border-[#EBECEF] shadow-xl p-1.5 space-y-0.5 animate-in fade-in zoom-in-95 duration-100 font-mts-compact"
          >
            <button
              type="button"
              onClick={() => {
                setEditingScriptId(targetScript.id);
                setEditingTitleDraft(targetScript.title);
                setContextMenu(null);
              }}
              className="w-full px-3 py-2 rounded-xl text-left text-xs font-semibold text-[#1D2023] hover:bg-[#F5F6F8] flex items-center gap-2.5 transition-colors cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5 text-[#626C77] shrink-0" />
              <span>Редактировать</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShareTargetScriptId(targetScript.id);
                setIsShareModalOpen(true);
                setContextMenu(null);
              }}
              className="w-full px-3 py-2 rounded-xl text-left text-xs font-semibold text-[#1D2023] hover:bg-[#F5F6F8] flex items-center gap-2.5 transition-colors cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5 text-[#626C77] shrink-0" />
              <span>Поделиться</span>
            </button>

            <div className="my-1 border-t border-[#F1F3F5]" />

            <button
              type="button"
              onClick={() => {
                handleDeleteScript(targetScript.id);
                setContextMenu(null);
              }}
              className="w-full px-3 py-2 rounded-xl text-left text-xs font-semibold text-[#E30613] hover:bg-red-50 flex items-center gap-2.5 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5 text-[#E30613] shrink-0" />
              <span>Удалить</span>
            </button>
          </div>
        );
      })()}

      {/* Отдельное окно «Поделиться скриптом» — выбор Подгруппы и Сотрудника без лишней подписи под заголовком */}
      {isShareModalOpen && (
        <div
          onClick={() => setIsShareModalOpen(false)}
          className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px] flex items-center justify-center p-4 animate-in fade-in duration-150 font-mts-compact"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-[480px] bg-white rounded-[28px] border border-[#EBECEF] shadow-2xl flex flex-col overflow-visible"
          >
            {/* Шапка окна — только заголовок «Поделиться скриптом» и крестик */}
            <div className="px-6 pt-5 pb-4 border-b border-[#F2F3F7] flex items-center justify-between">
              <h2 className="text-xl font-black text-[#1D2023] font-mts-extended">
                Поделиться скриптом
              </h2>
              <button
                type="button"
                onClick={() => setIsShareModalOpen(false)}
                aria-label="Закрыть окно"
                className="w-9 h-9 rounded-full bg-[#F2F3F7] hover:bg-[#E5E7EB] text-[#1D2023] flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4 stroke-[1.75]" />
              </button>
            </div>

            {/* Тело окна: быстрый поиск, чипсы подгрупп РГ/ВС и Избранные секции ТМ */}
            <div className="p-5">
              <NetworkRecipientPicker
                sectionKey="tm"
                selectedRecipientId={selectedRecipient.id}
                selectedGroupFilter={selectedRecipient.group}
                onSelect={(id, name, group) => setSelectedRecipient({ id, name, group })}
                allowBroadcastAll={effectiveIsSupervisor}
              />
            </div>

            {/* Нижние кнопки: ОТМЕНА и ОТПРАВИТЬ */}
            <div className="px-6 py-4 border-t border-[#F2F3F7] flex items-center gap-3.5">
              <button
                type="button"
                onClick={() => setIsShareModalOpen(false)}
                className="flex-1 h-12 rounded-full bg-[#F5F6F8] hover:bg-[#EAECEF] text-[#1D2023] text-xs font-bold uppercase tracking-wide transition-colors cursor-pointer"
              >
                ОТМЕНА
              </button>
              <button
                type="button"
                disabled={
                  !selectedRecipient.id ||
                  (selectedRecipient.id === 'all' && !effectiveIsSupervisor)
                }
                onClick={handleSendScriptToNetwork}
                className="flex-1 h-12 rounded-full bg-[#FF0023] hover:bg-[#E30613] disabled:opacity-45 text-white text-xs font-bold uppercase tracking-wide transition-colors shadow-sm cursor-pointer disabled:cursor-not-allowed"
              >
                ОТПРАВИТЬ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
