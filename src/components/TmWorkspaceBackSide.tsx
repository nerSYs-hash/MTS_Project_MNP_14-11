import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Plus, Trash2, Share2, ChevronDown, Check, X, Pencil } from 'lucide-react';
import { SupervisorAccount, loadAccounts } from './SupervisorAccessModal';
import {
  UrmEmployeeStatPackage,
  loadUrmSyncConfig,
  fetchAllDepartmentStatsFromUrmFolder,
} from '../utils/urmStatSync';

export interface TmWorkspaceBackSideProps {
  isFlippedActive: boolean;
  onFlipBackToMnp: () => void;
  activeAccount: SupervisorAccount | null;
}

export interface ScriptSkeletonItem {
  id: string;
  title: string;
  sharedFrom?: string;
}

interface SharedScriptNetworkPacket {
  packetId: string;
  scriptId: string;
  title: string;
  senderName: string;
  targetGroup: string; // 'all' или название подгруппы (РГ/ВС)
  targetOperatorId: string; // 'all' или ID/имя сотрудника
  targetOperatorName: string; // 'Все сотрудники' или ФИО сотрудника
  timestamp: number;
}

const STORAGE_TM_SCRIPTS_KEY = 'mts_tm_skeleton_scripts_v1';
const STORAGE_TM_SHARED_FEED_KEY = 'mts_tm_shared_scripts_feed_v1';
const STORAGE_TM_PROCESSED_PACKETS_KEY = 'mts_tm_processed_script_packets_v1';
const NETWORK_SHARED_SCRIPTS_FILENAME = 'tm_shared_scripts_v1.json';

const INITIAL_SKELETON_SCRIPTS: ScriptSkeletonItem[] = [
  { id: 'script-1', title: 'Скрипт 1' },
  { id: 'script-2', title: 'Скрипт 2' },
  { id: 'script-3', title: 'Скрипт 3' },
  { id: 'script-4', title: 'Скрипт 4' },
  { id: 'script-5', title: 'Скрипт 5' },
];

interface BuiltinEmployeeEntry {
  operatorId: string;
  operatorName: string;
  groupLeaderName: string;
}

// Эталонный перечень подгрупп и сотрудников (идентично «Статистика группы -> Фильтры»)
const BUILTIN_SAMPLE_EMPLOYEES: BuiltinEmployeeEntry[] = [
  { operatorId: 'usmanova', operatorName: 'Усманова Лилия Ахтямовна', groupLeaderName: 'Тарантина Ирина' },
  { operatorId: 'aliullin', operatorName: 'Алиуллин Рустам Ильнарович', groupLeaderName: 'Тарантина Ирина' },
  { operatorId: 'bespalova', operatorName: 'Беспалова Вера Александровна', groupLeaderName: 'Тарантина Ирина' },
  { operatorId: 'navlyutova', operatorName: 'Навлютова Алсу Ахтямовна', groupLeaderName: 'Попова Оксана' },
  { operatorId: 'polyanskaya', operatorName: 'Полянская Полина Алексеевна', groupLeaderName: 'Тарантина Ирина' },
  { operatorId: 'chadaev', operatorName: 'Чадаев Александр Владимирович', groupLeaderName: 'Попова Оксана' },
  { operatorId: 'dankin', operatorName: 'Данькин Алексей Евгеньевич', groupLeaderName: 'Тарантина Ирина' },
  { operatorId: 'sidorov', operatorName: 'Сидоров Сергей Александрович', groupLeaderName: 'Попова Оксана' },
  { operatorId: 'desyatnikova', operatorName: 'Десятникова Вера Викторовна', groupLeaderName: 'Попова Оксана' },
  { operatorId: 'klimenko', operatorName: 'Клименко Кирилл Игоревич', groupLeaderName: 'Тарантина Ирина' },
  { operatorId: 'arhireev', operatorName: 'Архиреев Станислав Власович', groupLeaderName: 'Тарантина Ирина' },
  { operatorId: 'dobychina', operatorName: 'Добычина Надежда Анатольевна', groupLeaderName: 'Попова Оксана' },
  { operatorId: 'polkanov', operatorName: 'Полканов Анатолий Николаевич', groupLeaderName: 'Тарантина Ирина' },
  { operatorId: 'bakunov', operatorName: 'Бакунов Дмитрий Алексеевич', groupLeaderName: 'Попова Оксана' },
  { operatorId: 'novotorzhentsev', operatorName: 'Новоторженцев Даниил Сергеевич', groupLeaderName: 'Тарантина Ирина' },
  { operatorId: 'sankovskaya', operatorName: 'Санковская Олеся Сергеевна', groupLeaderName: 'Попова Оксана' },
  { operatorId: 'vahitova', operatorName: 'Вахитова Эльмира Минивалиевна', groupLeaderName: 'Тарантина Ирина' },
  { operatorId: 'antonova', operatorName: 'Антонова Екатерина Львовна', groupLeaderName: 'Попова Оксана' },
];

// Кастомный выпадающий список МТС (идентично «Статистика группы -> Фильтры»)
const MtsDropdownSelect: React.FC<{
  value: string;
  options: { value: string; label: string }[];
  onChange: (nextValue: string) => void;
  ariaLabel?: string;
}> = ({ value, options, onChange, ariaLabel }) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isOpen]);

  const activeOption = options.find((o) => o.value === value) || options[0];

  return (
    <div ref={containerRef} className="relative w-full font-mts-compact">
      <button
        type="button"
        aria-label={ariaLabel}
        onClick={() => setIsOpen((prev) => !prev)}
        className={`w-full h-10 px-3.5 rounded-xl bg-white hover:bg-[#F2F3F7] border text-xs font-semibold text-[#1D2023] flex items-center justify-between gap-2.5 transition-all cursor-pointer focus:outline-none ${
          isOpen
            ? 'border-[#0077FF] ring-1 ring-[#0077FF]/30 bg-white'
            : 'border-[#D5D8DD] focus:border-[#0077FF] focus:ring-1 focus:ring-[#0077FF]/30'
        }`}
      >
        <span className="truncate">{activeOption ? activeOption.label : ''}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[#626C77] shrink-0 transition-transform duration-150 ${
            isOpen ? 'rotate-180 text-[#1D2023]' : ''
          }`}
        />
      </button>

      {isOpen && (
        <div className="absolute left-0 top-full mt-1.5 z-50 w-full min-w-[200px] max-h-60 overflow-y-auto bg-white rounded-2xl border border-[#EBECEF] shadow-xl p-1.5 space-y-0.5 animate-in fade-in zoom-in-95 duration-150">
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onChange(opt.value);
                  setIsOpen(false);
                }}
                className={`w-full px-3 py-2 rounded-xl text-left text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                  isSelected
                    ? 'bg-[#F2F3F7] text-[#1D2023] font-bold'
                    : 'text-[#1D2023] font-medium hover:bg-[#F8F9FB]'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {isSelected && <Check className="w-3.5 h-3.5 text-[#1D2023] shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

function loadSavedScripts(): ScriptSkeletonItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_TM_SCRIPTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed;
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
}) {
  if (typeof window === 'undefined') return;
  window.setTimeout(() => {
    window.dispatchEvent(
      new CustomEvent('mts-inapp-toast', {
        detail: {
          id: `tm_script_share_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          kind: 'share_imported',
          phone: `«${params.scriptTitle}»`,
          badgeText: 'Скрипты ТМ',
          title: params.isIncoming
            ? 'Новый скрипт добавлен в список скриптов'
            : 'Скрипт отправлен в локальную сеть',
          subtitle: `От: ${params.senderName} → ${params.targetDescription}`,
          timestamp: Date.now(),
        },
      })
    );
  }, 0);
}

interface ElectronNetBridge {
  urmSyncWrite?: (
    folderPath: string,
    fileName: string,
    content: string
  ) => Promise<{ ok: boolean; error?: string }>;
  urmSyncReadAll?: (
    folderPath: string
  ) => Promise<{ ok: boolean; files?: { name: string; content: string }[]; error?: string }>;
}

function getElectronNetBridge(): ElectronNetBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { electronAPI?: ElectronNetBridge }).electronAPI;
}

export const TmWorkspaceBackSide: React.FC<TmWorkspaceBackSideProps> = ({
  activeAccount,
}) => {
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

  // Модальное окно «Поделиться скриптом» (выбор Подгруппы и Сотрудника как в Фильтрах Статистики группы)
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [shareTargetScriptId, setShareTargetScriptId] = useState<string | null>(null);
  const [selectedGroupFilter, setSelectedGroupFilter] = useState<string>('all');
  const [selectedOperatorFilter, setSelectedOperatorFilter] = useState<string>('all');
  const [departmentPackages, setDepartmentPackages] = useState<UrmEmployeeStatPackage[]>([]);

  const broadcastRef = useRef<BroadcastChannel | null>(null);

  const activeScript = scripts.find((s) => s.id === activeScriptId) || scripts[0] || null;
  const scriptToShare =
    scripts.find((s) => s.id === shareTargetScriptId) || activeScript || null;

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
      setScripts((prev) => {
        const next = updater(prev);
        saveScriptsToStorage(next);
        return next;
      });
    },
    []
  );

  // Подгрузка пакетов сотрудников из общей сетевой папки при открытии окна «Поделиться»
  useEffect(() => {
    if (!isShareModalOpen) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchAllDepartmentStatsFromUrmFolder();
        if (!cancelled && res.ok) {
          setDepartmentPackages(res.packages);
        }
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isShareModalOpen]);

  // Список подгрупп (РГ / ВС) — точно как в «Статистика группы -> Фильтры»
  const availableGroups = React.useMemo(() => {
    const accounts = loadAccounts();
    const set = new Set<string>([
      ...BUILTIN_SAMPLE_EMPLOYEES.map((s) => s.groupLeaderName),
      ...departmentPackages.map((p) => (p.groupLeaderName || '').trim()),
      ...accounts.map((a) => (a.groupLeaderName || '').trim()),
    ]);
    set.delete('');
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ru'));
  }, [departmentPackages]);

  // Список сотрудников с учётом выбранной Подгруппы — точно как в «Статистика группы -> Фильтры»
  const availableEmployees = React.useMemo(() => {
    const employeeOptionsMap = new Map<string, string>();
    for (const s of BUILTIN_SAMPLE_EMPLOYEES) {
      if (
        selectedGroupFilter === 'all' ||
        s.groupLeaderName.toLowerCase() === selectedGroupFilter.toLowerCase()
      ) {
        employeeOptionsMap.set(s.operatorId, s.operatorName);
      }
    }
    for (const pkg of departmentPackages) {
      if (
        selectedGroupFilter === 'all' ||
        (pkg.groupLeaderName || '').toLowerCase() === selectedGroupFilter.toLowerCase()
      ) {
        if (pkg.operatorId && pkg.operatorName) {
          employeeOptionsMap.set(pkg.operatorId, pkg.operatorName);
        }
      }
    }
    for (const acc of loadAccounts()) {
      const accGroup = (acc.groupLeaderName || '').trim();
      if (
        selectedGroupFilter === 'all' ||
        accGroup.toLowerCase() === selectedGroupFilter.toLowerCase()
      ) {
        const name = (acc.fullName || acc.login || '').trim();
        if (acc.login && name) {
          employeeOptionsMap.set(acc.login, name);
        }
      }
    }
    return Array.from(employeeOptionsMap.entries()).map(([value, label]) => ({
      value,
      label,
    }));
  }, [selectedGroupFilter, departmentPackages]);

  // Приём входящего скрипта из локальной сети + добавление в список скриптов + уведомление
  const applyIncomingSharedPacket = useCallback(
    (packet: SharedScriptNetworkPacket, isLocalSenderEcho = false) => {
      if (!packet || !packet.packetId || !packet.title) return;
      const processed = loadProcessedPacketIds();
      if (processed.has(packet.packetId)) return;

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

      if ((!matchesGroup || !matchesPerson) && !isLocalSenderEcho) return;

      processed.add(packet.packetId);
      saveProcessedPacketIds(processed);

      if (!isLocalSenderEcho) {
        updateScriptsList((prev) => {
          const exists = prev.some(
            (s) =>
              s.id === packet.scriptId ||
              s.title.trim().toLowerCase() === packet.title.trim().toLowerCase()
          );
          if (exists) return prev;
          const newItem: ScriptSkeletonItem = {
            id: `shared-${packet.packetId}`,
            title: packet.title.trim(),
            sharedFrom: packet.senderName,
          };
          if (prev.length === 0) {
            setActiveScriptId(newItem.id);
          }
          return [...prev, newItem];
        });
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
      });
    },
    [getCurrentUserIdentity, updateScriptsList]
  );

  // Синхронизация пакетов скриптов по локальной сети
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
      const cfg = loadUrmSyncConfig();
      const api = getElectronNetBridge();
      if (!api?.urmSyncReadAll || !cfg.networkFolderPath?.trim()) return;
      try {
        const res = await api.urmSyncReadAll(cfg.networkFolderPath.trim());
        if (res.ok && Array.isArray(res.files)) {
          const feedFile = res.files.find((f) => f.name === NETWORK_SHARED_SCRIPTS_FILENAME);
          if (feedFile?.content) {
            const feed = JSON.parse(feedFile.content) as SharedScriptNetworkPacket[];
            if (Array.isArray(feed)) {
              for (const pkt of feed.slice(-20)) {
                applyIncomingSharedPacket(pkt, false);
              }
            }
          }
        }
      } catch {
        // ignore
      }
    };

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
    };
    updateScriptsList((prev) => [...prev, newItem]);
    setActiveScriptId(newItem.id);
  };

  // Сохранение переименования скрипта
  const handleCommitRenameScript = (id: string) => {
    const trimmed = editingTitleDraft.trim();
    if (trimmed) {
      updateScriptsList((prev) =>
        prev.map((item) => (item.id === id ? { ...item, title: trimmed } : item))
      );
    }
    setEditingScriptId(null);
    setEditingTitleDraft('');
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

  // Отправка выбранного скрипта по выбранной Подгруппе / Сотруднику
  const handleSendScriptToNetwork = async () => {
    if (!scriptToShare) return;
    const { displayName: senderName } = getCurrentUserIdentity();
    const chosenEmp = availableEmployees.find((e) => e.value === selectedOperatorFilter);

    const packet: SharedScriptNetworkPacket = {
      packetId: `pkt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      scriptId: scriptToShare.id,
      title: scriptToShare.title.trim() || 'Скрипт',
      senderName,
      targetGroup: selectedGroupFilter,
      targetOperatorId: selectedOperatorFilter,
      targetOperatorName: chosenEmp ? chosenEmp.label : 'Все сотрудники',
      timestamp: Date.now(),
    };

    try {
      const raw = localStorage.getItem(STORAGE_TM_SHARED_FEED_KEY);
      const prevFeed: SharedScriptNetworkPacket[] = raw ? JSON.parse(raw) : [];
      const nextFeed = [...(Array.isArray(prevFeed) ? prevFeed : []), packet].slice(-50);
      localStorage.setItem(STORAGE_TM_SHARED_FEED_KEY, JSON.stringify(nextFeed));
      broadcastRef.current?.postMessage({ type: 'tm_script_shared', packet });

      const cfg = loadUrmSyncConfig();
      const api = getElectronNetBridge();
      if (api?.urmSyncWrite && cfg.networkFolderPath?.trim()) {
        await api.urmSyncWrite(
          cfg.networkFolderPath.trim(),
          NETWORK_SHARED_SCRIPTS_FILENAME,
          JSON.stringify(nextFeed)
        );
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

        <div className="flex-1 p-5 overflow-y-auto">
          <div className="w-full h-full rounded-2xl bg-[#F4F5F7]/70 border border-dashed border-[#D5D8DD]" />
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

            {/* Тело окна: выбор Подгруппы и Сотрудника как в Статистике группы */}
            <div className="p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <span className="block text-xs font-semibold text-[#626C77]">Подгруппа</span>
                  <MtsDropdownSelect
                    value={selectedGroupFilter}
                    ariaLabel="Выбор подгруппы"
                    options={[
                      { value: 'all', label: 'Все подгруппы' },
                      ...availableGroups.map((g) => ({ value: g, label: g })),
                    ]}
                    onChange={(nextVal) => {
                      setSelectedGroupFilter(nextVal);
                      setSelectedOperatorFilter('all');
                    }}
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-semibold text-[#626C77]">Сотрудник</span>
                  <MtsDropdownSelect
                    value={selectedOperatorFilter}
                    ariaLabel="Выбор сотрудника"
                    options={[
                      { value: 'all', label: 'Все сотрудники' },
                      ...availableEmployees,
                    ]}
                    onChange={(nextVal) => setSelectedOperatorFilter(nextVal)}
                  />
                </div>
              </div>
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
                onClick={handleSendScriptToNetwork}
                className="flex-1 h-12 rounded-full bg-[#FF0023] hover:bg-[#E30613] text-white text-xs font-bold uppercase tracking-wide transition-colors shadow-sm cursor-pointer"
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
