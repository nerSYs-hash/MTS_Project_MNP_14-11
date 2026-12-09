import React, { useState, useEffect, useMemo } from 'react';
import { Search, Star, Users } from 'lucide-react';
import {
  BUILTIN_GROUP_EMPLOYEES,
  UrmEmployeeStatPackage,
  UrmUserRole,
  fetchAllDepartmentStatsFromUrmFolder,
  pullOrgConfigFromNetworkFolder,
  resolveAccountRole,
} from '../utils/urmStatSync';
import { loadAccounts } from './SupervisorAccessModal';

export type RecipientSectionKey = 'tm' | 'queue' | 'competitors';

const SECTION_FAVORITES_KEYS: Record<RecipientSectionKey, string> = {
  tm: 'mts_fav_recipients_tm_v1',
  queue: 'mts_fav_recipients_queue_v1',
  competitors: 'mts_fav_recipients_competitors_v1',
};

export interface NetworkRecipientItem {
  id: string;
  name: string;
  groupLeaderName: string;
  role: UrmUserRole;
}

interface NetworkRecipientPickerProps {
  sectionKey: RecipientSectionKey;
  allowBroadcastAll?: boolean;
  selectedRecipientId: string;
  selectedGroupFilter: string;
  onSelect: (recipientId: string, recipientName: string, targetGroup: string) => void;
  disabled?: boolean;
  maxHeightClass?: string;
}

function loadSectionFavorites(sectionKey: RecipientSectionKey): string[] {
  try {
    const raw = localStorage.getItem(SECTION_FAVORITES_KEYS[sectionKey]);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
      }
    }
  } catch {
    // ignore
  }
  return [];
}

function saveSectionFavorites(sectionKey: RecipientSectionKey, ids: string[]): void {
  try {
    localStorage.setItem(SECTION_FAVORITES_KEYS[sectionKey], JSON.stringify(ids));
  } catch {
    // ignore
  }
}

function formatShortLastFirstName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]} ${parts[1]}`;
  }
  return fullName.trim();
}

export const NetworkRecipientPicker: React.FC<NetworkRecipientPickerProps> = ({
  sectionKey,
  allowBroadcastAll = false,
  selectedRecipientId,
  onSelect,
  disabled = false,
  maxHeightClass = 'max-h-56',
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => loadSectionFavorites(sectionKey));
  const [departmentPackages, setDepartmentPackages] = useState<UrmEmployeeStatPackage[]>([]);
  const [accountsVersion, setAccountsVersion] = useState(0);

  useEffect(() => {
    setFavoriteIds(loadSectionFavorites(sectionKey));
  }, [sectionKey]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await pullOrgConfigFromNetworkFolder().catch(() => {});
        if (!cancelled) setAccountsVersion((v) => v + 1);
        const res = await fetchAllDepartmentStatsFromUrmFolder();
        if (!cancelled && res.ok) {
          setDepartmentPackages(res.packages);
        }
      } catch {
        // ignore
      }
    })();

    const onOrgUpdated = () => {
      if (!cancelled) setAccountsVersion((v) => v + 1);
    };
    window.addEventListener('mts-org-config-updated', onOrgUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener('mts-org-config-updated', onOrgUpdated);
    };
  }, []);

  const allRecipients = useMemo<NetworkRecipientItem[]>(() => {
    const map = new Map<string, NetworkRecipientItem>();

    for (const emp of BUILTIN_GROUP_EMPLOYEES) {
      map.set(emp.operatorId.toLowerCase(), {
        id: emp.operatorId,
        name: emp.operatorName,
        groupLeaderName: emp.groupLeaderName,
        role: 'expert',
      });
    }

    for (const pkg of departmentPackages) {
      const id = (pkg.operatorId || '').trim();
      const name = (pkg.operatorName || id).trim();
      if (!id) continue;
      const key = id.toLowerCase();
      const prev = map.get(key);
      map.set(key, {
        id: prev?.id || id,
        name: name || prev?.name || id,
        groupLeaderName: (pkg.groupLeaderName || prev?.groupLeaderName || '').trim(),
        role: prev?.role || 'expert',
      });
    }

    for (const acc of loadAccounts()) {
      const id = (acc.login || '').trim();
      if (!id) continue;
      const key = id.toLowerCase();
      const prev = map.get(key);
      const resolvedRole = resolveAccountRole(acc);
      map.set(key, {
        id,
        name: (acc.fullName || prev?.name || id).trim(),
        groupLeaderName: (acc.groupLeaderName || prev?.groupLeaderName || '').trim(),
        role: resolvedRole,
      });
    }

    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }, [departmentPackages, accountsVersion]);

  const toggleFavorite = (recipientId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (disabled) return;
    const lower = recipientId.toLowerCase();
    const exists = favoriteIds.some((id) => id.toLowerCase() === lower);
    const next = exists
      ? favoriteIds.filter((id) => id.toLowerCase() !== lower)
      : [...favoriteIds, recipientId];
    setFavoriteIds(next);
    saveSectionFavorites(sectionKey, next);
  };

  const isFavorite = (recipientId: string) =>
    favoriteIds.some((id) => id.toLowerCase() === recipientId.toLowerCase());

  const filteredRecipients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allRecipients;
    return allRecipients.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q) ||
        r.groupLeaderName.toLowerCase().includes(q)
    );
  }, [allRecipients, searchQuery]);

  const favoriteRecipients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allRecipients.filter((r) => {
      if (!isFavorite(r.id)) return false;
      if (!q) return true;
      return r.name.toLowerCase().includes(q) || r.id.toLowerCase().includes(q);
    });
  }, [allRecipients, favoriteIds, searchQuery]);

  const qLower = searchQuery.trim().toLowerCase();
  const showBroadcastRow =
    allowBroadcastAll && (!qLower || 'всем сотрудникам'.includes(qLower) || 'все'.includes(qLower));
  const isBroadcastAllSelected = allowBroadcastAll && selectedRecipientId === 'all';

  return (
    <div className="space-y-2.5 font-mts-compact">
      {/* 1. Поле быстрого поиска */}
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-[#8C95A0] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          disabled={disabled}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Поиск по имени или логину..."
          className="w-full h-9 pl-8.5 pr-3 rounded-xl bg-[#F4F5F7] focus:bg-white border border-[#EBECEF] focus:border-[#0077FF] focus:ring-1 focus:ring-[#0077FF]/25 text-xs font-medium text-[#1D2023] placeholder:text-[#8C95A0] focus:outline-none transition-all disabled:opacity-50"
        />
      </div>

      {/* 2. Компактный ряд «Избранные» в 1 строку (без системного скроллбара, в формате Фамилия Имя) */}
      {favoriteRecipients.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden pb-0.5">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#626C77] shrink-0 mr-0.5">
            <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
            <span>Избранные:</span>
          </span>
          {favoriteRecipients.map((fav) => {
            const isSelected = selectedRecipientId.toLowerCase() === fav.id.toLowerCase();
            return (
              <button
                key={`fav-${fav.id}`}
                type="button"
                disabled={disabled}
                onClick={() => onSelect(fav.id, fav.name, fav.groupLeaderName || 'all')}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50 ${
                  isSelected
                    ? 'bg-[#0077FF]/[0.07] ring-1 ring-inset ring-[#0077FF]/40 text-[#1D2023]'
                    : 'bg-[#F4F5F7] hover:bg-[#EAECEF] text-[#1D2023]'
                }`}
              >
                <span>{formatShortLastFirstName(fav.name)}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* 3. Лёгкий список сотрудников в 1 строку без рамок и тяжёлой заливки */}
      <div className={`${maxHeightClass} overflow-y-auto space-y-1 pr-2`}>
        {showBroadcastRow && (
          <div
            onClick={() => {
              if (disabled) return;
              onSelect('all', 'Всем сотрудникам', 'all');
            }}
            role="button"
            tabIndex={disabled ? -1 : 0}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !disabled) {
                e.preventDefault();
                onSelect('all', 'Всем сотрудникам', 'all');
              }
            }}
            className={`rounded-xl px-3 py-2.5 flex items-center justify-between gap-3 transition-colors cursor-pointer select-none ${
              isBroadcastAllSelected
                ? 'bg-[#0077FF]/[0.07] ring-1 ring-inset ring-[#0077FF]/40 text-[#1D2023]'
                : 'hover:bg-[#F4F5F7] text-[#1D2023]'
            } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
          >
            <div className="min-w-0 flex-1 flex items-center gap-2">
              <Users
                className={`w-4 h-4 shrink-0 ${
                  isBroadcastAllSelected ? 'text-[#0077FF]' : 'text-[#626C77]'
                }`}
              />
              <span className="text-[13.5px] font-medium text-[#1D2023] truncate">
                Всем сотрудникам
              </span>
            </div>
          </div>
        )}

        {filteredRecipients.map((emp) => {
          const isSelected = selectedRecipientId.toLowerCase() === emp.id.toLowerCase();
          const starred = isFavorite(emp.id);

          return (
            <div
              key={emp.id}
              onClick={() => {
                if (disabled) return;
                onSelect(emp.id, emp.name, emp.groupLeaderName || 'all');
              }}
              role="button"
              tabIndex={disabled ? -1 : 0}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === ' ') && !disabled) {
                  e.preventDefault();
                  onSelect(emp.id, emp.name, emp.groupLeaderName || 'all');
                }
              }}
              className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl transition-colors cursor-pointer select-none ${
                isSelected
                  ? 'bg-[#0077FF]/[0.07] ring-1 ring-inset ring-[#0077FF]/40 text-[#1D2023]'
                  : 'hover:bg-[#F4F5F7] text-[#1D2023]'
              } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              <span className="min-w-0 flex-1 text-[13.5px] font-medium text-[#1D2023] truncate">
                {emp.name}
              </span>

              <button
                type="button"
                disabled={disabled}
                onClick={(e) => toggleFavorite(emp.id, e)}
                title={starred ? 'Убрать из избранных' : 'Добавить в избранные'}
                aria-label={starred ? 'Убрать из избранных' : 'Добавить в избранные'}
                className="shrink-0 w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer hover:bg-white text-[#B0B7C0] hover:text-amber-500"
              >
                <Star
                  className={`w-3.5 h-3.5 ${
                    starred ? 'fill-amber-400 text-amber-400' : ''
                  }`}
                />
              </button>
            </div>
          );
        })}

        {!showBroadcastRow && filteredRecipients.length === 0 && (
          <div className="py-6 text-center text-xs text-[#626C77]">
            Сотрудники не найдены
          </div>
        )}
      </div>
    </div>
  );
};
