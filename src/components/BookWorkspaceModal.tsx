import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import {
  Plus,
  Filter,
  Download,
  Settings,
  Search,
  X,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Check,
  Trash2,
  TrendingUp,
  Table as TableIcon,
  ArrowUpRight,
  ArrowDownLeft,
  RotateCcw,
  ChevronDown,
  AlertTriangle,
} from 'lucide-react';
import { ShiftHistoryRecord, ShiftStats } from '../types';
import { INITIAL_SHIFT_HISTORY } from '../utils/storage';
import {
  UrmSyncConfig,
  UrmUserRole,
  UrmEmployeeStatPackage,
  GroupKpiTargetsConfig,
  loadUrmSyncConfig,
  saveUrmSyncConfig,
  loadGroupKpiTargets,
  saveGroupKpiTargets,
  detectOsUsername,
  fetchAllDepartmentStatsFromUrmFolder,
  publishOrgConfigToNetworkFolder,
  pullOrgConfigFromNetworkFolder,
  hasNativeUrmIpcBridge,
  formatSecondsToHms,
  getMoscowDateIso,
  formatIsoToRuDate,
  recordDateToMoscowIso,
  shouldMaskShiftRecord,
  maskPhoneForAntifraud,
  maskLinkForAntifraud,
  deleteEmployeeRecordInUrmFolder,
  OrgAccountRecord,
  loadOrgAccountsFromStorage,
  buildGroupHierarchyOptions,
  matchesGroupHierarchyFilter,
} from '../utils/urmStatSync';

interface BookWorkspaceModalProps {
  isOpen: boolean;
  onClose: () => void;
  records?: ShiftHistoryRecord[];
  stats?: ShiftStats;
  isSupervisorReader?: boolean;
  currentRole?: UrmUserRole;
  onDeleteRecord?: (id: string) => void;
  onReturnSharedLeadToQueue?: (record: ShiftHistoryRecord) => void;
}

type FilterQuickPreset = 'today' | 'yesterday' | 'week' | 'month' | 'custom';
type ColumnId =
  | 'date'
  | 'time'
  | 'ready'
  | 'operator'
  | 'phone'
  | 'deleted'
  | 'type'
  | 'attempts'
  | 'link'
  | 'city'
  | 'note';
type ChartPeriod = 'day' | 'week' | 'month' | 'year';
type ChartMetricId =
  | 'saved'
  | 'mnp'
  | 'callback'
  | 'auto'
  | 'refused'
  | 'unreachable'
  | 'unreachableCallback'
  | 'unreachableAuto';
type MainWorkspaceView = 'table' | 'chart';
type DataScopeMode = 'own' | 'department';
type GroupTableMode = 'log' | 'daily_summary' | 'monthly_plan' | 'plans_norm';
type ConversionKpiLevel = 'aggression' | 'target' | 'tolerance' | 'below';

const KPI_LEVEL_STYLES: Record<
  ConversionKpiLevel,
  {
    cellClass: string;
    label: string;
    rank: number;
  }
> = {
  aggression: {
    cellClass: 'bg-[#4472C4] text-white font-semibold',
    label: 'Агрессия',
    rank: 4,
  },
  target: {
    cellClass: 'bg-[#B7E4C7] text-[#0F5132] font-semibold',
    label: 'Цель',
    rank: 3,
  },
  tolerance: {
    cellClass: 'bg-[#FFE699] text-[#664D03] font-semibold',
    label: 'Допуск',
    rank: 2,
  },
  below: {
    cellClass: 'bg-[#F8BBC4] text-[#7A1424] font-semibold',
    label: 'Ниже цели',
    rank: 1,
  },
};

function evaluateConversionLevel(
  conversionPct: number,
  isTrainee: boolean,
  targets: GroupKpiTargetsConfig
): ConversionKpiLevel {
  const scale = isTrainee ? targets.trainee : targets.regular;
  if (conversionPct >= scale.aggression) return 'aggression';
  if (conversionPct >= scale.target) return 'target';
  if (conversionPct >= scale.tolerance) return 'tolerance';
  return 'below';
}

function getPlanCompletionCellClass(planPct: number): string {
  if (planPct >= 80) return 'bg-[#B7E4C7] text-[#0F5132] font-semibold';
  if (planPct >= 65) return 'bg-[#FFE699] text-[#664D03] font-semibold';
  return 'bg-[#F8BBC4] text-[#7A1424] font-semibold';
}

function formatPctRu(val: number, decimals: number = 1): string {
  return `${val.toFixed(decimals).replace('.', ',')}%`;
}

interface BuiltinSampleEmployee {
  key: string;
  operatorId: string;
  operatorName: string;
  groupLeaderName: string;
  isTrainee: boolean;
  monthlyPlan: number;
  daily: {
    processed: number;
    saved: number;
    refused: number;
    readySeconds?: number;
  };
  monthly: {
    processed: number;
    saved: number;
    refused: number;
  };
}

// Неудаляемый эталонный перечень сотрудников группы (разные уровни конверсии + стажёры в единой таблице)
const BUILTIN_SAMPLE_EMPLOYEES: BuiltinSampleEmployee[] = [
  {
    key: 'usmanova',
    operatorId: 'usmanova',
    operatorName: 'Усманова Лилия Ахтямовна',
    groupLeaderName: 'Тарантина Ирина',
    isTrainee: false,
    monthlyPlan: 216,
    daily: { processed: 55, saved: 42, refused: 10 }, // 76,4% — Агрессия (Штат)
    monthly: { processed: 512, saved: 318, refused: 134 }, // План 147%, Конв 62% — Агрессия
  },
  {
    key: 'aliullin',
    operatorId: 'aliullin',
    operatorName: 'Алиуллин Рустам Ильнарович',
    groupLeaderName: 'Тарантина Ирина',
    isTrainee: false,
    monthlyPlan: 222,
    daily: { processed: 48, saved: 31, refused: 11 }, // 64,6% — Агрессия (Штат)
    monthly: { processed: 251, saved: 178, refused: 52 }, // План 80%, Конв 71% — Агрессия
  },
  {
    key: 'bespalova',
    operatorId: 'bespalova',
    operatorName: 'Беспалова Вера Александровна',
    groupLeaderName: 'Тарантина Ирина',
    isTrainee: false,
    monthlyPlan: 193,
    daily: { processed: 52, saved: 29, refused: 14 }, // 55,8% — Агрессия (Штат)
    monthly: { processed: 321, saved: 199, refused: 84 }, // План 103%, Конв 62% — Агрессия
  },
  {
    key: 'navlyutova',
    operatorId: 'navlyutova',
    operatorName: 'Навлютова Алсу Ахтямовна',
    groupLeaderName: 'Попова Оксана',
    isTrainee: false,
    monthlyPlan: 400,
    daily: { processed: 65, saved: 34, refused: 17 }, // 52,3% — Агрессия (Штат)
    monthly: { processed: 763, saved: 412, refused: 230 }, // План 103%, Конв 54% — Агрессия
  },
  {
    key: 'polyanskaya',
    operatorId: 'polyanskaya',
    operatorName: 'Полянская Полина Алексеевна',
    groupLeaderName: 'Тарантина Ирина',
    isTrainee: true,
    monthlyPlan: 200,
    daily: { processed: 28, saved: 13, refused: 6 }, // 46,4% — Агрессия по шкале Стажёра (>=46%)
    monthly: { processed: 412, saved: 196, refused: 128 }, // План 98%, Конв 48% — Агрессия (Стажёр)
  },
  {
    key: 'chadaev',
    operatorId: 'chadaev',
    operatorName: 'Чадаев Александр Владимирович',
    groupLeaderName: 'Попова Оксана',
    isTrainee: false,
    monthlyPlan: 484,
    daily: { processed: 58, saved: 29, refused: 16 }, // 50,0% — Цель (Штат)
    monthly: { processed: 967, saved: 474, refused: 310 }, // План 98%, Конв 49% — Цель
  },
  {
    key: 'dankin',
    operatorId: 'dankin',
    operatorName: 'Данькин Алексей Евгеньевич',
    groupLeaderName: 'Тарантина Ирина',
    isTrainee: false,
    monthlyPlan: 484,
    daily: { processed: 66, saved: 31, refused: 15 }, // 47,0% — Цель (Штат)
    monthly: { processed: 1036, saved: 518, refused: 320 }, // План 107%, Конв 50% — Цель
  },
  {
    key: 'sidorov',
    operatorId: 'sidorov',
    operatorName: 'Сидоров Сергей Александрович',
    groupLeaderName: 'Попова Оксана',
    isTrainee: false,
    monthlyPlan: 485,
    daily: { processed: 60, saved: 27, refused: 21 }, // 45,0% — Цель (Штат)
    monthly: { processed: 884, saved: 442, refused: 295 }, // План 91%, Конв 50% — Цель
  },
  {
    key: 'desyatnikova',
    operatorId: 'desyatnikova',
    operatorName: 'Десятникова Вера Викторовна',
    groupLeaderName: 'Попова Оксана',
    isTrainee: true,
    monthlyPlan: 220,
    daily: { processed: 34, saved: 14, refused: 9 }, // 41,2% — Цель по шкале Стажёра (>=40%)
    monthly: { processed: 390, saved: 164, refused: 140 }, // План 75%, Конв 42% — Цель (Стажёр)
  },
  {
    key: 'klimenko',
    operatorId: 'klimenko',
    operatorName: 'Клименко Кирилл Игоревич',
    groupLeaderName: 'Тарантина Ирина',
    isTrainee: false,
    monthlyPlan: 421,
    daily: { processed: 83, saved: 36, refused: 31 }, // 43,4% — Допуск (Штат)
    monthly: { processed: 1072, saved: 472, refused: 390 }, // План 112%, Конв 44% — Цель
  },
  {
    key: 'arhireev',
    operatorId: 'arhireev',
    operatorName: 'Архиреев Станислав Власович',
    groupLeaderName: 'Тарантина Ирина',
    isTrainee: false,
    monthlyPlan: 391,
    daily: { processed: 50, saved: 21, refused: 16 }, // 42,0% — Допуск (Штат)
    monthly: { processed: 633, saved: 266, refused: 240 }, // План 68%, Конв 42% — Допуск
  },
  {
    key: 'dobychina',
    operatorId: 'dobychina',
    operatorName: 'Добычина Надежда Анатольевна',
    groupLeaderName: 'Попова Оксана',
    isTrainee: false,
    monthlyPlan: 244,
    daily: { processed: 42, saved: 17, refused: 16 }, // 40,5% — Допуск (Штат)
    monthly: { processed: 483, saved: 198, refused: 195 }, // План 81%, Конв 41% — Допуск
  },
  {
    key: 'polkanov',
    operatorId: 'polkanov',
    operatorName: 'Полканов Анатолий Николаевич',
    groupLeaderName: 'Тарантина Ирина',
    isTrainee: false,
    monthlyPlan: 489,
    daily: { processed: 44, saved: 17, refused: 19 }, // 38,6% — Ниже цели (Штат)
    monthly: { processed: 952, saved: 362, refused: 410 }, // План 74%, Конв 38% — Ниже цели
  },
  {
    key: 'bakunov',
    operatorId: 'bakunov',
    operatorName: 'Бакунов Дмитрий Алексеевич',
    groupLeaderName: 'Попова Оксана',
    isTrainee: false,
    monthlyPlan: 488,
    daily: { processed: 53, saved: 19, refused: 19 }, // 35,8% — Ниже цели (Штат)
    monthly: { processed: 1181, saved: 449, refused: 490 }, // План 92%, Конв 38% — Ниже цели
  },
  {
    key: 'novotorzhentsev',
    operatorId: 'novotorzhentsev',
    operatorName: 'Новоторженцев Даниил Сергеевич',
    groupLeaderName: 'Тарантина Ирина',
    isTrainee: true,
    monthlyPlan: 236,
    daily: { processed: 31, saved: 11, refused: 12 }, // 35,5% — Допуск по шкале Стажёра (>=32%)
    monthly: { processed: 337, saved: 118, refused: 145 }, // План 50%, Конв 35% — Допуск (Стажёр)
  },
  {
    key: 'sankovskaya',
    operatorId: 'sankovskaya',
    operatorName: 'Санковская Олеся Сергеевна',
    groupLeaderName: 'Попова Оксана',
    isTrainee: false,
    monthlyPlan: 490,
    daily: { processed: 73, saved: 26, refused: 36 }, // 35,6% — Ниже цели (Штат)
    monthly: { processed: 788, saved: 284, refused: 360 }, // План 58%, Конв 36% — Ниже цели
  },
  {
    key: 'vahitova',
    operatorId: 'vahitova',
    operatorName: 'Вахитова Эльмира Минивалиевна',
    groupLeaderName: 'Тарантина Ирина',
    isTrainee: false,
    monthlyPlan: 359,
    daily: { processed: 37, saved: 12, refused: 16 }, // 32,4% — Ниже цели (Штат)
    monthly: { processed: 688, saved: 248, refused: 310 }, // План 69%, Конв 36% — Ниже цели
  },
  {
    key: 'antonova',
    operatorId: 'antonova',
    operatorName: 'Антонова Екатерина Львовна',
    groupLeaderName: 'Попова Оксана',
    isTrainee: false,
    monthlyPlan: 480,
    daily: { processed: 57, saved: 13, refused: 27 }, // 22,8% — Ниже цели (Штат)
    monthly: { processed: 612, saved: 202, refused: 290 }, // План 42%, Конв 33% — Ниже цели
  },
];

interface ChartDataPoint {
  label: string;
  subLabel: string;
  saved: number;               // Всего сохранено (MNP + По времени + Авто)
  mnp: number;                 // Внешние MNP, сохраненные сразу без перезвона
  callback: number;            // Сохранено после перезвона «По времени»
  auto: number;                // Сохранено после «Авто» дозвона
  unreachable: number;         // Недозвон 3/3 (всего: По времени + Авто)
  unreachableCallback: number; // Недозвон 3/3 «По времени»
  unreachableAuto: number;     // Недозвон 3/3 «Авто»
  refused: number;             // Реальные отказы в диалоге
  totalCalls: number;          // Всего контактов
  conversion: number;          // % конверсии
}

// Расширяемый реестр показателей для крупных карточек сверху и графиков (цвета 1-в-1 совпадают с точками в таблице и кольце)
const CHART_METRICS: {
  id: ChartMetricId;
  label: string;
  shortLabel: string;
  color: string;
  glowColor: string;
  dotColor: string;
  badgeBg: string;
}[] = [
  {
    id: 'saved',
    label: 'Сохранения (всего)',
    shortLabel: 'Сохранения',
    color: '#10B981',
    glowColor: 'rgba(16, 185, 129, 0.35)',
    dotColor: '#10B981',
    badgeBg: 'bg-emerald-50 text-emerald-600',
  },
  {
    id: 'mnp',
    label: 'MNP сразу (без перезвона)',
    shortLabel: 'MNP сразу',
    color: '#109E59',
    glowColor: 'rgba(16, 158, 89, 0.35)',
    dotColor: '#109E59',
    badgeBg: 'bg-emerald-50 text-emerald-700',
  },
  {
    id: 'callback',
    label: 'По времени',
    shortLabel: 'По времени',
    color: '#0077FF',
    glowColor: 'rgba(0, 119, 255, 0.35)',
    dotColor: '#0077FF',
    badgeBg: 'bg-blue-50 text-[#0077FF]',
  },
  {
    id: 'auto',
    label: 'Автоответчик',
    shortLabel: 'Авто',
    color: '#6366F1',
    glowColor: 'rgba(99, 102, 241, 0.35)',
    dotColor: '#6366F1',
    badgeBg: 'bg-indigo-50 text-indigo-600',
  },
  {
    id: 'refused',
    label: 'Отказы',
    shortLabel: 'Отказ',
    color: '#E30613',
    glowColor: 'rgba(227, 6, 19, 0.35)',
    dotColor: '#E30613',
    badgeBg: 'bg-rose-50 text-[#E30613]',
  },
  {
    id: 'unreachable',
    label: 'Недозвон',
    shortLabel: 'Недозвон',
    color: '#F59E0B',
    glowColor: 'rgba(245, 158, 11, 0.35)',
    dotColor: '#F59E0B',
    badgeBg: 'bg-amber-50 text-amber-600',
  },
  {
    id: 'unreachableCallback',
    label: 'Недозвон (По времени)',
    shortLabel: 'Недозвон (По времени)',
    color: '#F59E0B',
    glowColor: 'rgba(245, 158, 11, 0.35)',
    dotColor: '#F59E0B',
    badgeBg: 'bg-amber-50 text-amber-600',
  },
  {
    id: 'unreachableAuto',
    label: 'Недозвон (Авто)',
    shortLabel: 'Недозвон (Авто)',
    color: '#D97706',
    glowColor: 'rgba(217, 119, 6, 0.35)',
    dotColor: '#D97706',
    badgeBg: 'bg-amber-50 text-amber-700',
  },
];

const MONTH_NAMES_RU = [
  'Январь',
  'Февраль',
  'Март',
  'Апрель',
  'Май',
  'Июнь',
  'Июль',
  'Август',
  'Сентябрь',
  'Октябрь',
  'Ноябрь',
  'Декабрь',
];

const WEEKDAYS_RU = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

const TABLE_COLUMNS: {
  id: ColumnId;
  label: string;
  defaultWidth: number;
  minWidth: number;
  maxWidth: number;
  hideSort: boolean;
}[] = [
  { id: 'date', label: 'Дата', defaultWidth: 56, minWidth: 42, maxWidth: 140, hideSort: true },
  { id: 'time', label: 'Время', defaultWidth: 78, minWidth: 62, maxWidth: 180, hideSort: false },
  { id: 'ready', label: 'Реди', defaultWidth: 88, minWidth: 74, maxWidth: 150, hideSort: false },
  { id: 'operator', label: 'Сотрудник', defaultWidth: 145, minWidth: 95, maxWidth: 260, hideSort: false },
  { id: 'phone', label: 'Номер телефона', defaultWidth: 142, minWidth: 110, maxWidth: 280, hideSort: false },
  { id: 'deleted', label: 'Удален', defaultWidth: 74, minWidth: 64, maxWidth: 100, hideSort: true },
  { id: 'type', label: 'Тип', defaultWidth: 135, minWidth: 95, maxWidth: 240, hideSort: false },
  { id: 'attempts', label: 'Кол-во попыток', defaultWidth: 118, minWidth: 96, maxWidth: 160, hideSort: false },
  { id: 'link', label: 'Ссылка', defaultWidth: 230, minWidth: 110, maxWidth: 550, hideSort: false },
  { id: 'city', label: 'Город', defaultWidth: 135, minWidth: 80, maxWidth: 280, hideSort: false },
  { id: 'note', label: 'Заметка', defaultWidth: 260, minWidth: 110, maxWidth: 600, hideSort: false },
];

const DEFAULT_COLUMN_WIDTHS: Record<ColumnId, number> = {
  date: 56,
  time: 78,
  ready: 88,
  operator: 145,
  phone: 142,
  deleted: 74,
  type: 135,
  attempts: 118,
  link: 230,
  city: 135,
  note: 260,
};

const STORAGE_COL_WIDTHS_KEY = 'mts_shift_stats_col_widths_v7';
const MIN_DISPLAY_ROWS = 10;

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function formatDateRu(d: Date): string {
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}.${month}.${year}`;
}

function parseDateRu(dateStr: string): Date | null {
  if (!dateStr) return null;
  const parts = dateStr.trim().split('.');
  if (parts.length !== 3) return null;
  const day = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10) - 1;
  const year = parseInt(parts[2], 10);
  if (Number.isNaN(day) || Number.isNaN(month) || Number.isNaN(year)) return null;
  return new Date(year, month, day);
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function isBetweenDays(target: Date, start: Date, end: Date): boolean {
  const t = startOfDay(target).getTime();
  const s = startOfDay(start).getTime();
  const e = startOfDay(end).getTime();
  return t > Math.min(s, e) && t < Math.max(s, e);
}

function isWithinDateRangeInclusive(target: Date, start: Date, end: Date): boolean {
  const t = startOfDay(target).getTime();
  const s = startOfDay(start).getTime();
  const e = startOfDay(end).getTime();
  return t >= Math.min(s, e) && t <= Math.max(s, e);
}

function getMonthGridDays(year: number, month: number): (Date | null)[] {
  const firstDayOfMonth = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const startWeekday = (firstDayOfMonth.getDay() + 6) % 7;

  const cells: (Date | null)[] = [];
  for (let i = 0; i < startWeekday; i++) {
    cells.push(null);
  }
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push(new Date(year, month, day));
  }
  return cells;
}

/**
 * Фирменный выпадающий список в дизайне МТС (без системной синей рамки и без черной обводки)
 */
const MtsDropdownSelect: React.FC<{
  value: string;
  options: { value: string; label: string }[];
  onChange: (nextValue: string) => void;
  minWidthClass?: string;
  ariaLabel?: string;
}> = ({ value, options, onChange, minWidthClass = 'min-w-[170px]', ariaLabel }) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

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
    <div ref={containerRef} className={`relative ${minWidthClass} font-mts-compact`}>
      <button
        type="button"
        aria-label={ariaLabel}
        onClick={() => setIsOpen((prev) => !prev)}
        className={`w-full h-9 px-3.5 rounded-xl bg-white hover:bg-[#F2F3F7] border text-xs font-semibold text-[#1D2023] flex items-center justify-between gap-2.5 transition-all cursor-pointer focus:outline-none ${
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
        <div className="absolute left-0 top-full mt-1.5 z-40 w-full min-w-[200px] max-h-60 overflow-y-auto bg-white rounded-2xl border border-[#EBECEF] shadow-xl p-1.5 space-y-0.5 animate-in fade-in zoom-in-95 duration-150">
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

export const BookWorkspaceModal: React.FC<BookWorkspaceModalProps> = ({
  isOpen,
  onClose,
  records = INITIAL_SHIFT_HISTORY,
  stats,
  isSupervisorReader: isSupervisorReaderProp,
  currentRole: _currentRole,
  onDeleteRecord,
  onReturnSharedLeadToQueue,
}) => {
  // Поиск в шапке (сворачивается в круглую кнопку-лупу и плавно раскрывается при нажатии)
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchExpanded, setIsSearchExpanded] = useState(false);
  const [isTableDropdownOpen, setIsTableDropdownOpen] = useState(false);
  const [copiedRowId, setCopiedRowId] = useState<string | null>(null);
  const [copiedPhoneId, setCopiedPhoneId] = useState<string | null>(null);
  const [moscowTodayIso, setMoscowTodayIso] = useState<string>(() => getMoscowDateIso());
  const [pendingDeleteRow, setPendingDeleteRow] = useState<ShiftHistoryRecord | null>(null);
  const [isDeletingRow, setIsDeletingRow] = useState<boolean>(false);

  // Чистое переключение «Таблица / График» на весь экран (без жирной черной полосы)
  const [mainView, setMainView] = useState<MainWorkspaceView>('table');

  // Бесконтактная передача и сбор статистики группы (общая папка)
  const [urmConfig, setUrmConfig] = useState<UrmSyncConfig>(() => loadUrmSyncConfig());
  const effectiveIsSupervisor =
    isSupervisorReaderProp !== undefined
      ? isSupervisorReaderProp
      : urmConfig.isSupervisorReader === true;
  const prevEffectiveSupervisorRef = useRef<boolean>(effectiveIsSupervisor);
  const [dataScope, setDataScope] = useState<DataScopeMode>(() =>
    (isSupervisorReaderProp ?? loadUrmSyncConfig().isSupervisorReader) ? 'department' : 'own'
  );
  const [groupTableMode, setGroupTableMode] = useState<GroupTableMode>('daily_summary');
  const dataScopeRef = useRef<DataScopeMode>(dataScope);
  const groupTableModeRef = useRef<GroupTableMode>(groupTableMode);
  dataScopeRef.current = dataScope;
  groupTableModeRef.current = groupTableMode;

  const isForbiddenGroupLog =
    !effectiveIsSupervisor && dataScope === 'department' && groupTableMode === 'log';
  const effectiveDataScope: DataScopeMode = isForbiddenGroupLog ? 'own' : dataScope;
  const effectiveGroupTableMode: GroupTableMode =
    !effectiveIsSupervisor && groupTableMode === 'log' ? 'daily_summary' : groupTableMode;
  const [departmentPackages, setDepartmentPackages] = useState<UrmEmployeeStatPackage[]>([]);
  const [departmentRecords, setDepartmentRecords] = useState<ShiftHistoryRecord[]>([]);
  const [selectedOperatorFilter, setSelectedOperatorFilter] = useState<string>('all');
  const [selectedGroupFilter, setSelectedGroupFilter] = useState<string>('all');
  const [orgAccounts, setOrgAccounts] = useState<OrgAccountRecord[]>(() =>
    loadOrgAccountsFromStorage()
  );
  const [groupKpiTargets, setGroupKpiTargets] = useState<GroupKpiTargetsConfig>(() =>
    loadGroupKpiTargets()
  );
  const [dailySortKey, setDailySortKey] = useState<
    'name' | 'processed' | 'saved' | 'conversion' | 'refusedShare' | 'ready'
  >('conversion');
  const [dailySortAsc, setDailySortAsc] = useState<boolean>(false);
  const [monthlySortKey, setMonthlySortKey] = useState<
    'name' | 'saved' | 'planPct' | 'conversion' | 'level'
  >('name');
  const [monthlySortAsc, setMonthlySortAsc] = useState<boolean>(true);
  const [lastSyncTimestamp, setLastSyncTimestamp] = useState<number | null>(null);
  const [hasUnsavedNormChanges, setHasUnsavedNormChanges] = useState<boolean>(false);
  const [isSavingNorm, setIsSavingNorm] = useState<boolean>(false);
  const [justSavedNorm, setJustSavedNorm] = useState<boolean>(false);
  const [normInputDrafts, setNormInputDrafts] = useState<Record<string, string>>({});
  const hasUnsavedNormChangesRef = useRef<boolean>(false);
  const wasOpenRef = useRef<boolean>(false);
  const orgPublishTimerRef = useRef<number | null>(null);
  const normSavedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    hasUnsavedNormChangesRef.current = hasUnsavedNormChanges;
  }, [hasUnsavedNormChanges]);

  useEffect(() => {
    return () => {
      if (orgPublishTimerRef.current) {
        window.clearTimeout(orgPublishTimerRef.current);
      }
      if (normSavedTimerRef.current) {
        window.clearTimeout(normSavedTimerRef.current);
      }
    };
  }, []);

  const updateNormTargetsDraft = (next: GroupKpiTargetsConfig) => {
    setGroupKpiTargets(next);
    setHasUnsavedNormChanges(true);
    setJustSavedNorm(false);
    if (normSavedTimerRef.current) {
      window.clearTimeout(normSavedTimerRef.current);
      normSavedTimerRef.current = null;
    }
  };

  const getNormNumericInputValue = (draftKey: string, numericVal: number): string => {
    return normInputDrafts[draftKey] !== undefined
      ? normInputDrafts[draftKey]
      : String(numericVal);
  };

  const handleNormThresholdChange = (
    section: 'regular' | 'trainee',
    field: 'tolerance' | 'target' | 'aggression',
    rawValue: string
  ) => {
    let cleaned = rawValue.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
    if (cleaned !== '' && Number(cleaned) > 100) {
      cleaned = '100';
    }
    const draftKey = `${section}:${field}`;
    setNormInputDrafts((prev) => ({ ...prev, [draftKey]: cleaned }));

    if (cleaned === '') {
      setHasUnsavedNormChanges(true);
      setJustSavedNorm(false);
      return;
    }

    const numericVal = Math.max(0, Math.min(100, Number(cleaned)));
    updateNormTargetsDraft({
      ...groupKpiTargets,
      [section]: {
        ...groupKpiTargets[section],
        [field]: numericVal,
      },
    });
  };

  const handleNormThresholdBlur = (
    section: 'regular' | 'trainee',
    field: 'tolerance' | 'target' | 'aggression'
  ) => {
    const draftKey = `${section}:${field}`;
    const draftVal = normInputDrafts[draftKey];
    setNormInputDrafts((prev) => {
      if (!(draftKey in prev)) return prev;
      const copy = { ...prev };
      delete copy[draftKey];
      return copy;
    });
    if (draftVal === '') {
      updateNormTargetsDraft({
        ...groupKpiTargets,
        [section]: {
          ...groupKpiTargets[section],
          [field]: 0,
        },
      });
    }
  };

  const handleNormPlanChange = (
    empKey: string,
    currentOverride: { monthlyPlan: number; isTrainee: boolean },
    rawValue: string
  ) => {
    const cleaned = rawValue.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
    const draftKey = `plan:${empKey}`;
    setNormInputDrafts((prev) => ({ ...prev, [draftKey]: cleaned }));

    if (cleaned === '' || cleaned === '0') {
      setHasUnsavedNormChanges(true);
      setJustSavedNorm(false);
      return;
    }

    const nextPlan = Math.max(1, Number(cleaned));
    updateNormTargetsDraft({
      ...groupKpiTargets,
      employees: {
        ...groupKpiTargets.employees,
        [empKey]: {
          ...currentOverride,
          monthlyPlan: nextPlan,
        },
      },
    });
  };

  const handleNormPlanBlur = (
    empKey: string,
    currentOverride: { monthlyPlan: number; isTrainee: boolean }
  ) => {
    const draftKey = `plan:${empKey}`;
    const draftVal = normInputDrafts[draftKey];
    setNormInputDrafts((prev) => {
      if (!(draftKey in prev)) return prev;
      const copy = { ...prev };
      delete copy[draftKey];
      return copy;
    });
    if (draftVal === '' || draftVal === '0') {
      updateNormTargetsDraft({
        ...groupKpiTargets,
        employees: {
          ...groupKpiTargets.employees,
          [empKey]: {
            ...currentOverride,
            monthlyPlan: 1,
          },
        },
      });
    }
  };

  const handleSaveAndPublishNormTargets = async () => {
    if (!effectiveIsSupervisor || isSavingNorm) return;

    const finalized: GroupKpiTargetsConfig = {
      ...groupKpiTargets,
      regular: { ...groupKpiTargets.regular },
      trainee: { ...groupKpiTargets.trainee },
      employees: { ...groupKpiTargets.employees },
    };

    (['regular', 'trainee'] as const).forEach((sec) => {
      (['tolerance', 'target', 'aggression'] as const).forEach((fld) => {
        const draft = normInputDrafts[`${sec}:${fld}`];
        if (draft !== undefined) {
          finalized[sec][fld] = draft === '' ? 0 : Math.max(0, Math.min(100, Number(draft)));
        }
      });
    });

    Object.keys(normInputDrafts).forEach((key) => {
      if (key.startsWith('plan:')) {
        const empKey = key.slice(5);
        const draft = normInputDrafts[key];
        const existing = finalized.employees[empKey];
        if (existing) {
          finalized.employees[empKey] = {
            ...existing,
            monthlyPlan: draft === '' || draft === '0' ? 1 : Math.max(1, Number(draft)),
          };
        }
      }
    });

    setNormInputDrafts({});
    setGroupKpiTargets(finalized);
    saveGroupKpiTargets(finalized);

    if (urmConfig.operatorId) {
      try {
        const key = `mts_user_personal_prefs_v1_${urmConfig.operatorId.trim().toLowerCase()}`;
        const existing = JSON.parse(localStorage.getItem(key) || '{}');
        existing['mts_group_kpi_targets_v1'] = JSON.stringify(finalized);
        localStorage.setItem(key, JSON.stringify(existing));
      } catch {
        // ignore
      }
    }

    setIsSavingNorm(true);
    setJustSavedNorm(false);
    if (normSavedTimerRef.current) {
      window.clearTimeout(normSavedTimerRef.current);
      normSavedTimerRef.current = null;
    }
    try {
      const author =
        urmConfig.operatorName?.trim() ||
        urmConfig.groupLeaderName?.trim() ||
        urmConfig.operatorId?.trim() ||
        'Руководитель';
      const res = await publishOrgConfigToNetworkFolder(author);
      setHasUnsavedNormChanges(false);
      hasUnsavedNormChangesRef.current = false;
      setJustSavedNorm(true);
      normSavedTimerRef.current = window.setTimeout(() => {
        setJustSavedNorm(false);
        normSavedTimerRef.current = null;
      }, 2000);

      if (res.ok) {
        window.dispatchEvent(
          new CustomEvent('mts-inapp-toast', {
            detail: {
              id: `norm_saved_${Date.now()}`,
              kind: 'info',
              phone: 'Статистика и КПЭ',
              badgeText: 'Норма КПЭ',
              title: 'Планы КПЭ сохранены',
              subtitle: `Обновил: ${author}`,
              autoDismissMs: 4500,
              timestamp: Date.now(),
            },
          })
        );
      }
    } finally {
      setIsSavingNorm(false);
    }
  };

  // Автоопределение системного логина Windows (например, kiklimenko) и проверка подключенной папки
  useEffect(() => {
    let active = true;
    detectOsUsername().then((osUser) => {
      if (!active || !osUser) return;
      setUrmConfig((prev) => {
        if (prev.operatorId && prev.operatorName) return prev;
        const next: UrmSyncConfig = {
          ...prev,
          operatorId: prev.operatorId || osUser,
          operatorName: prev.operatorName || osUser,
        };
        saveUrmSyncConfig(next);
        return next;
      });
    });
    return () => {
      active = false;
    };
  }, []);

  // Синхронизируем urmConfig и цели группы с активным профилем и сетью, НЕ сбрасывая открытую таблицу при фоновых обновлениях
  useEffect(() => {
    let active = true;
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;

    if (justOpened) {
      const cfg = loadUrmSyncConfig();
      setUrmConfig(cfg);
      setOrgAccounts(loadOrgAccountsFromStorage());
      if (!hasUnsavedNormChangesRef.current) {
        setGroupKpiTargets(loadGroupKpiTargets());
        setNormInputDrafts({});
      }
      setDataScope(cfg.isSupervisorReader ? 'department' : 'own');
      setJustSavedNorm(false);

      pullOrgConfigFromNetworkFolder()
        .then((res) => {
          if (!active) return;
          if (res.ok && res.updated) {
            const refreshedCfg = loadUrmSyncConfig();
            setUrmConfig(refreshedCfg);
            setOrgAccounts(loadOrgAccountsFromStorage());
            if (!hasUnsavedNormChangesRef.current) {
              setGroupKpiTargets(loadGroupKpiTargets());
            }
          }
        })
        .catch(() => {});
    }

    const handleOrgSync = () => {
      if (!active) return;
      const refreshedCfg = loadUrmSyncConfig();
      setUrmConfig(refreshedCfg);
      setOrgAccounts(loadOrgAccountsFromStorage());
      if (!hasUnsavedNormChangesRef.current || !refreshedCfg.isSupervisorReader) {
        setGroupKpiTargets(loadGroupKpiTargets());
      }
      if (!refreshedCfg.isSupervisorReader) {
        if (dataScopeRef.current === 'department' && groupTableModeRef.current === 'log') {
          setDataScope('own');
          setGroupTableMode('daily_summary');
          setSelectedGroupFilter('all');
          setSelectedOperatorFilter('all');
        }
        setIsTableDropdownOpen(false);
        setPendingDeleteRow(null);
        setHasUnsavedNormChanges(false);
        hasUnsavedNormChangesRef.current = false;
        setNormInputDrafts({});
        setJustSavedNorm(false);
      }
    };
    window.addEventListener('mts-org-config-updated', handleOrgSync);
    window.addEventListener('mts-urm-sync-config-changed', handleOrgSync);
    window.addEventListener('storage', handleOrgSync);

    return () => {
      active = false;
      window.removeEventListener('mts-org-config-updated', handleOrgSync);
      window.removeEventListener('mts-urm-sync-config-changed', handleOrgSync);
      window.removeEventListener('storage', handleOrgSync);
    };
  }, [isOpen]);

  const refreshDepartmentFolderStats = useCallback(
    async (customCfg?: UrmSyncConfig) => {
      const cfg = customCfg || urmConfig;
      try {
        const res = await fetchAllDepartmentStatsFromUrmFolder(cfg);
        if (res.ok) {
          setDepartmentPackages(res.packages);
          setDepartmentRecords(res.allRecords);
          setLastSyncTimestamp(res.timestamp);
        }
      } catch {
        // ignore
      }
    },
    [urmConfig]
  );

  // Мгновенная реакция на повышение (Эксперт -> РГ/ВС) и понижение (РГ/ВС -> Эксперт), даже когда окно уже открыто
  useEffect(() => {
    const wasSupervisor = prevEffectiveSupervisorRef.current;
    prevEffectiveSupervisorRef.current = effectiveIsSupervisor;

    if (wasSupervisor && !effectiveIsSupervisor) {
      if (dataScopeRef.current === 'department' && groupTableModeRef.current === 'log') {
        setDataScope('own');
        setGroupTableMode('daily_summary');
        setSelectedGroupFilter('all');
        setSelectedOperatorFilter('all');
      }
      setIsTableDropdownOpen(false);
      setPendingDeleteRow(null);
      setHasUnsavedNormChanges(false);
      hasUnsavedNormChangesRef.current = false;
      setNormInputDrafts({});
      setJustSavedNorm(false);
    } else if (!wasSupervisor && effectiveIsSupervisor) {
      if (isOpen) {
        refreshDepartmentFolderStats(loadUrmSyncConfig());
      }
    }
  }, [effectiveIsSupervisor, isOpen, refreshDepartmentFolderStats]);

  // Автообновление сводки отдела каждые 15 секунд, когда открыто окно у руководителя (Рустам / РГ)
  useEffect(() => {
    if (!isOpen) return;
    if (effectiveIsSupervisor || effectiveDataScope === 'department') {
      refreshDepartmentFolderStats();
      const timer = window.setInterval(() => {
        refreshDepartmentFolderStats();
      }, 15000);
      return () => window.clearInterval(timer);
    }
  }, [isOpen, effectiveIsSupervisor, effectiveDataScope, refreshDepartmentFolderStats]);

  // Капсульный режим графика: все типы слоями или выбранный показатель отдельно
  const [equalizerStacked, setEqualizerStacked] = useState<boolean>(true);
  const [isChartAnimatedIn, setIsChartAnimatedIn] = useState<boolean>(false);

  // Плавное изначальное появление графиков при открытии вкладки «График»
  useEffect(() => {
    if (!isOpen || mainView !== 'chart') {
      setIsChartAnimatedIn(false);
      return;
    }
    setIsChartAnimatedIn(false);
    let raf1 = 0;
    let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        setIsChartAnimatedIn(true);
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [isOpen, mainView]);

  // Блокируем прокрутку основной страницы под окном «Статистика смен»
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      document.documentElement.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
    };
  }, [isOpen]);

  // Состояния внутри графика (Период, Показатель, Слои, Наведённый столбец)
  const [chartPeriod, setChartPeriod] = useState<ChartPeriod>('day');
  const [activeMetric, setActiveMetric] = useState<ChartMetricId>('saved');
  const [hoveredPointIdx, setHoveredPointIdx] = useState<number | null>(null);
  const [hoveredBarSlotIdx, setHoveredBarSlotIdx] = useState<number | null>(null);
  const [hoveredChartCategory, setHoveredChartCategory] = useState<
    'mnp' | 'callback' | 'auto' | 'unreachable' | 'refused' | null
  >(null);
  const [hoveredBarCapsuleKey, setHoveredBarCapsuleKey] = useState<string | null>(null);
  const [visibleChartLayers, setVisibleChartLayers] = useState<{
    mnp: boolean;
    callback: boolean;
    auto: boolean;
    unreachable: boolean;
    refused: boolean;
  }>({
    mnp: true,
    callback: true,
    auto: true,
    unreachable: true,
    refused: true,
  });
  const [hoveredDonutSegment, setHoveredDonutSegment] = useState<{
    key: string;
    label: string;
    count: number;
    color: string;
    angleRad: number;
  } | null>(null);

  // Видимость колонок таблицы (сохраняется по умолчанию в localStorage)
  const [visibleColumns, setVisibleColumns] = useState<Record<ColumnId, boolean>>(() => {
    const defaults: Record<ColumnId, boolean> = {
      date: true,
      time: true,
      ready: true,
      operator: false,
      phone: true,
      deleted: true,
      type: true,
      attempts: true,
      link: true,
      city: true,
      note: true,
    };
    try {
      const raw = localStorage.getItem('mts_shift_stats_visible_cols_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        return { ...defaults, ...parsed };
      }
    } catch {
      // ignore
    }
    return defaults;
  });

  useEffect(() => {
    try {
      localStorage.setItem('mts_shift_stats_visible_cols_v1', JSON.stringify(visibleColumns));
      if (urmConfig.operatorId) {
        const key = `mts_user_personal_prefs_v1_${urmConfig.operatorId.trim().toLowerCase()}`;
        const existing = JSON.parse(localStorage.getItem(key) || '{}');
        existing['mts_shift_stats_visible_cols_v1'] = JSON.stringify(visibleColumns);
        localStorage.setItem(key, JSON.stringify(existing));
      }
    } catch {
      // ignore
    }
  }, [visibleColumns, urmConfig.operatorId]);

  // Ширины всех столбцов с сохранением в localStorage
  const [colWidths, setColWidths] = useState<Record<ColumnId, number>>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_COL_WIDTHS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return { ...DEFAULT_COLUMN_WIDTHS, ...parsed };
      }
    } catch {
      // ignore
    }
    return { ...DEFAULT_COLUMN_WIDTHS };
  });

  const [activeDragCol, setActiveDragCol] = useState<ColumnId | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_COL_WIDTHS_KEY, JSON.stringify(colWidths));
      if (urmConfig.operatorId) {
        const key = `mts_user_personal_prefs_v1_${urmConfig.operatorId.trim().toLowerCase()}`;
        const existing = JSON.parse(localStorage.getItem(key) || '{}');
        existing[STORAGE_COL_WIDTHS_KEY] = JSON.stringify(colWidths);
        localStorage.setItem(key, JSON.stringify(existing));
      }
    } catch {
      // ignore
    }
  }, [colWidths, urmConfig.operatorId]);

  // Состояние активных окон/поповеров в шапке
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [isDownloadDropdownOpen, setIsDownloadDropdownOpen] = useState(false);
  const [isOptionsModalOpen, setIsOptionsModalOpen] = useState(false);

  // Состояние фильтра дат (по умолчанию — текущий реальный день «Сегодня»)
  const [activePreset, setActivePreset] = useState<FilterQuickPreset>('today');
  const [startDate, setStartDate] = useState<Date>(() => startOfDay(new Date()));
  const [endDate, setEndDate] = useState<Date>(() => startOfDay(new Date()));

  // Временный выбор периода внутри календаря
  const [calendarBaseDate, setCalendarBaseDate] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [tempStartDate, setTempStartDate] = useState<Date>(() => startOfDay(new Date()));
  const [tempEndDate, setTempEndDate] = useState<Date>(() => startOfDay(new Date()));
  const [isSelectingEnd, setIsSelectingEnd] = useState<boolean>(false);

  // При открытии окна синхронизируем «Сегодня» с актуальной датой и обновляем московскую дату для антифрод-маскирования (00:00 МСК)
  useEffect(() => {
    if (!isOpen) return;
    setMoscowTodayIso(getMoscowDateIso());
    if (activePreset === 'today') {
      const today = startOfDay(new Date());
      setStartDate(today);
      setEndDate(today);
    }
    const timer = window.setInterval(() => {
      const nextIso = getMoscowDateIso();
      setMoscowTodayIso((prev) => (prev === nextIso ? prev : nextIso));
    }, 30000);
    return () => window.clearInterval(timer);
  }, [isOpen, activePreset]);

  const isRowMaskedForViewer = useCallback(
    (row: ShiftHistoryRecord): boolean =>
      shouldMaskShiftRecord(row, effectiveIsSupervisor, moscowTodayIso),
    [effectiveIsSupervisor, moscowTodayIso]
  );

  const getDisplayPhoneForViewer = useCallback(
    (row: ShiftHistoryRecord): string =>
      isRowMaskedForViewer(row) ? maskPhoneForAntifraud(row.phone) : row.phone,
    [isRowMaskedForViewer]
  );

  const getDisplayLinkForViewer = useCallback(
    (row: ShiftHistoryRecord): string =>
      isRowMaskedForViewer(row) ? maskLinkForAntifraud(row.link) : row.link,
    [isRowMaskedForViewer]
  );

  const downloadMenuRef = useRef<HTMLDivElement | null>(null);
  const tableDropdownRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Базовый источник записей в зависимости от режима: «Моя смена» или «Группа»
  const activeSourceRecords = useMemo<ShiftHistoryRecord[]>(() => {
    if (effectiveDataScope === 'department') {
      return departmentRecords.filter((r) => {
        if (r.shareDirection === 'received') return false;
        if (selectedOperatorFilter !== 'all' && r.operatorId !== selectedOperatorFilter) {
          return false;
        }
        if (
          selectedGroupFilter !== 'all' &&
          !matchesGroupHierarchyFilter(r.operatorId, r.groupLeaderName, selectedGroupFilter, orgAccounts)
        ) {
          return false;
        }
        return true;
      });
    }
    return records.filter((r) => r.shareDirection !== 'received');
  }, [
    effectiveDataScope,
    departmentRecords,
    records,
    selectedOperatorFilter,
    selectedGroupFilter,
    orgAccounts,
  ]);

  // 1. Единая фильтрация по дате / периоду (используется и в Таблице, и в Графике)
  const dateFilteredRecords = useMemo<ShiftHistoryRecord[]>(() => {
    return activeSourceRecords.filter((r) => {
      const parsed =
        parseDateRu(r.date) || (r.timestamp ? startOfDay(new Date(r.timestamp)) : null);
      if (!parsed) return true;
      return isWithinDateRangeInclusive(parsed, startDate, endDate);
    });
  }, [activeSourceRecords, startDate, endDate]);

  // Реальный расчёт данных графика за День / Неделю / Месяц / Год из единого отфильтрованного источника
  const chartData = useMemo<ChartDataPoint[]>(() => {
    const now = new Date();
    const todayStart = startOfDay(now);
    const todayStr = formatDateRu(todayStart);
    const includesToday = isWithinDateRangeInclusive(todayStart, startDate, endDate);

    interface SlotBucket {
      label: string;
      subLabel: string;
      mnp: number;
      callback: number;
      auto: number;
      refused: number;
      unreachableCallback: number;
      unreachableAuto: number;
    }

    const createEmptyBucket = (label: string, subLabel: string): SlotBucket => ({
      label,
      subLabel,
      mnp: 0,
      callback: 0,
      auto: 0,
      refused: 0,
      unreachableCallback: 0,
      unreachableAuto: 0,
    });

    const classifyAndAdd = (bucket: SlotBucket, rec: ShiftHistoryRecord) => {
      if (rec.deletedByOperator || rec.type === 'Удален') return;
      if (rec.type === 'MNP') {
        bucket.mnp += 1;
      } else if (rec.type === 'По времени' || (rec.type as string) === 'По просьбе') {
        bucket.callback += 1;
      } else if (rec.type === 'АВТО') {
        bucket.auto += 1;
      } else if (rec.type === 'Недозвон (По времени)') {
        bucket.unreachableCallback += 1;
      } else if (rec.type === 'Недозвон (Авто)') {
        bucket.unreachableAuto += 1;
      } else if (rec.type === 'Отказ') {
        bucket.refused += 1;
      }
    };

    const parseRecordDate = (rec: ShiftHistoryRecord): Date | null => {
      const parsed = parseDateRu(rec.date);
      if (parsed) return parsed;
      if (rec.timestamp) {
        const dt = new Date(rec.timestamp);
        if (!Number.isNaN(dt.getTime())) return startOfDay(dt);
      }
      return null;
    };

    const parseRecordHour = (rec: ShiftHistoryRecord): number => {
      const m = (rec.time || '').trim().match(/^(\d{1,2}):(\d{2})/);
      if (m) {
        const hh = parseInt(m[1], 10);
        if (!Number.isNaN(hh) && hh >= 0 && hh <= 23) return hh;
      }
      if (rec.timestamp) {
        const dt = new Date(rec.timestamp);
        if (!Number.isNaN(dt.getTime())) return dt.getHours();
      }
      return now.getHours();
    };

    const getDayHourSlotIndex = (hour: number): number => {
      if (hour < 10) return 0;
      if (hour < 12) return 1;
      if (hour < 14) return 2;
      if (hour < 16) return 3;
      if (hour < 18) return 4;
      if (hour < 20) return 5;
      return 6;
    };

    let buckets: SlotBucket[] = [];
    let todaySlotIndex = -1;

    if (chartPeriod === 'day') {
      buckets = [
        createEmptyBucket('08–10', '08:00–10:00'),
        createEmptyBucket('10–12', '10:00–12:00'),
        createEmptyBucket('12–14', '12:00–14:00'),
        createEmptyBucket('14–16', '14:00–16:00'),
        createEmptyBucket('16–18', '16:00–18:00'),
        createEmptyBucket('18–20', '18:00–20:00'),
        createEmptyBucket('20+', '20:00+'),
      ];
      todaySlotIndex = includesToday ? getDayHourSlotIndex(now.getHours()) : -1;

      dateFilteredRecords.forEach((rec) => {
        const slotIdx = getDayHourSlotIndex(parseRecordHour(rec));
        classifyAndAdd(buckets[slotIdx], rec);
      });
    } else if (chartPeriod === 'week') {
      const spanDays = Math.round(
        (startOfDay(endDate).getTime() - startOfDay(startDate).getTime()) / 86400000
      );
      const weekDates: Date[] = [];
      if (spanDays === 6) {
        for (let i = 0; i < 7; i++) {
          const d = new Date(
            startDate.getFullYear(),
            startDate.getMonth(),
            startDate.getDate() + i
          );
          weekDates.push(d);
        }
      } else {
        const anchor = startOfDay(endDate);
        const mondayOffset = (anchor.getDay() + 6) % 7;
        const mondayDate = new Date(
          anchor.getFullYear(),
          anchor.getMonth(),
          anchor.getDate() - mondayOffset
        );
        for (let i = 0; i < 7; i++) {
          weekDates.push(
            new Date(
              mondayDate.getFullYear(),
              mondayDate.getMonth(),
              mondayDate.getDate() + i
            )
          );
        }
      }

      buckets = weekDates.map((d) => {
        const wd = WEEKDAYS_RU[(d.getDay() + 6) % 7];
        return createEmptyBucket(wd, formatDateRu(d));
      });
      todaySlotIndex = includesToday
        ? weekDates.findIndex((d) => isSameDay(d, todayStart))
        : -1;

      dateFilteredRecords.forEach((rec) => {
        const recDate = parseRecordDate(rec);
        if (!recDate) return;
        const slotIdx = weekDates.findIndex((d) => isSameDay(d, recDate));
        if (slotIdx >= 0) {
          classifyAndAdd(buckets[slotIdx], rec);
        }
      });
    } else if (chartPeriod === 'month') {
      const targetYear = endDate.getFullYear();
      const targetMonth = endDate.getMonth();
      const daysInMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
      const monthName = MONTH_NAMES_RU[targetMonth];
      buckets = [
        createEmptyBucket('1–5', `1–5 · ${monthName}`),
        createEmptyBucket('6–10', `6–10 · ${monthName}`),
        createEmptyBucket('11–15', `11–15 · ${monthName}`),
        createEmptyBucket('16–20', `16–20 · ${monthName}`),
        createEmptyBucket('21–25', `21–25 · ${monthName}`),
        createEmptyBucket(`26–${daysInMonth}`, `26–${daysInMonth} · ${monthName}`),
      ];
      todaySlotIndex =
        includesToday &&
        todayStart.getFullYear() === targetYear &&
        todayStart.getMonth() === targetMonth
          ? Math.min(5, Math.floor((now.getDate() - 1) / 5))
          : -1;

      dateFilteredRecords.forEach((rec) => {
        const recDate = parseRecordDate(rec);
        if (
          !recDate ||
          recDate.getFullYear() !== targetYear ||
          recDate.getMonth() !== targetMonth
        ) {
          return;
        }
        const slotIdx = Math.min(5, Math.floor((recDate.getDate() - 1) / 5));
        classifyAndAdd(buckets[slotIdx], rec);
      });
    } else {
      const targetYear = endDate.getFullYear();
      const shortMonths = [
        'Янв',
        'Фев',
        'Мар',
        'Апр',
        'Май',
        'Июн',
        'Июл',
        'Авг',
        'Сен',
        'Окт',
        'Ноя',
        'Дек',
      ];
      buckets = shortMonths.map((shortM, mIdx) =>
        createEmptyBucket(shortM, `${MONTH_NAMES_RU[mIdx]} ${targetYear}`)
      );
      todaySlotIndex =
        includesToday && todayStart.getFullYear() === targetYear ? now.getMonth() : -1;

      dateFilteredRecords.forEach((rec) => {
        const recDate = parseRecordDate(rec);
        if (!recDate || recDate.getFullYear() !== targetYear) return;
        const slotIdx = recDate.getMonth();
        classifyAndAdd(buckets[slotIdx], rec);
      });
    }

    // Ручные корректировки (+1/-1 с главного экрана) применяем ТОЛЬКО для своей смены и только если в выбранный период входит сегодня
    if (effectiveDataScope === 'own' && stats && includesToday && todaySlotIndex >= 0 && buckets[todaySlotIndex]) {
      let recTodaySaved = 0;
      let recTodayRefused = 0;
      let recTodayUnreachCb = 0;
      let recTodayUnreachAuto = 0;

      dateFilteredRecords.forEach((rec) => {
        if (rec.deletedByOperator || rec.type === 'Удален') return;
        const recDate = parseRecordDate(rec);
        if (!recDate || !isSameDay(recDate, todayStart)) return;
        if (
          rec.type === 'MNP' ||
          rec.type === 'По времени' ||
          (rec.type as string) === 'По просьбе' ||
          rec.type === 'АВТО'
        ) {
          recTodaySaved += 1;
        } else if (rec.type === 'Отказ') {
          recTodayRefused += 1;
        } else if (rec.type === 'Недозвон (По времени)') {
          recTodayUnreachCb += 1;
        } else if (rec.type === 'Недозвон (Авто)') {
          recTodayUnreachAuto += 1;
        }
      });

      const deltaSaved = Math.max(0, (stats.savedCount || 0) - recTodaySaved);
      const deltaRefused = Math.max(0, (stats.refusedCount || 0) - recTodayRefused);
      const statsUnreachCb = stats.unreachableCallbackCount ?? 0;
      const statsUnreachAuto = stats.unreachableAutoCount ?? 0;
      const statsUnreachTotal = stats.unreachableCount || 0;
      const deltaUnreachCb = Math.max(0, statsUnreachCb - recTodayUnreachCb);
      const deltaUnreachAuto = Math.max(0, statsUnreachAuto - recTodayUnreachAuto);
      const remUnreach = Math.max(
        0,
        statsUnreachTotal -
          (recTodayUnreachCb + recTodayUnreachAuto + deltaUnreachCb + deltaUnreachAuto)
      );

      buckets[todaySlotIndex].mnp += deltaSaved;
      buckets[todaySlotIndex].refused += deltaRefused;
      buckets[todaySlotIndex].unreachableCallback += deltaUnreachCb;
      buckets[todaySlotIndex].unreachableAuto += deltaUnreachAuto + remUnreach;
    } else if (
      effectiveDataScope === 'department' &&
      includesToday &&
      todaySlotIndex >= 0 &&
      buckets[todaySlotIndex]
    ) {
      departmentPackages.forEach((pkg) => {
        if (selectedOperatorFilter !== 'all' && pkg.operatorId !== selectedOperatorFilter) return;
        if (
          selectedGroupFilter !== 'all' &&
          !matchesGroupHierarchyFilter(
            pkg.operatorId,
            pkg.groupLeaderName,
            selectedGroupFilter,
            orgAccounts
          )
        ) {
          return;
        }
        if (pkg.todayDate !== todayStr || !pkg.todayStats || pkg.todayStats.totalCalls <= 0) {
          return;
        }
        const pkgTodayRecs = (pkg.records || []).filter((r) => {
          if (r.deletedByOperator || r.type === 'Удален') return false;
          if (r.shareDirection === 'received') return false;
          const d = parseRecordDate(r);
          return d ? isSameDay(d, todayStart) : false;
        });
        if (pkgTodayRecs.length === 0) {
          buckets[todaySlotIndex].mnp += pkg.todayStats.savedCount || 0;
          buckets[todaySlotIndex].refused += pkg.todayStats.refusedCount || 0;
          buckets[todaySlotIndex].unreachableAuto += pkg.todayStats.unreachableCount || 0;
        }
      });
    }

    return buckets.map((b) => {
      const saved = b.mnp + b.callback + b.auto;
      const unreachable = b.unreachableCallback + b.unreachableAuto;
      const totalCalls = saved + b.refused + unreachable;
      const conversion = totalCalls > 0 ? Math.round((saved / totalCalls) * 100) : 0;
      return {
        label: b.label,
        subLabel: b.subLabel,
        saved,
        mnp: b.mnp,
        callback: b.callback,
        auto: b.auto,
        unreachable,
        unreachableCallback: b.unreachableCallback,
        unreachableAuto: b.unreachableAuto,
        refused: b.refused,
        totalCalls,
        conversion,
      };
    });
  }, [
    chartPeriod,
    dateFilteredRecords,
    activeSourceRecords,
    effectiveDataScope,
    records,
    departmentRecords,
    departmentPackages,
    selectedGroupFilter,
    selectedOperatorFilter,
    orgAccounts,
    startDate,
    endDate,
    stats,
  ]);

  const chartSummary = useMemo(() => {
    const periodSaved = chartData.reduce((acc, d) => acc + d.saved, 0);
    const periodMnp = chartData.reduce((acc, d) => acc + d.mnp, 0);
    const periodCallback = chartData.reduce((acc, d) => acc + d.callback, 0);
    const periodAuto = chartData.reduce((acc, d) => acc + d.auto, 0);
    const periodUnreachableCallback = chartData.reduce(
      (acc, d) => acc + d.unreachableCallback,
      0
    );
    const periodUnreachableAuto = chartData.reduce(
      (acc, d) => acc + d.unreachableAuto,
      0
    );
    const periodRefused = chartData.reduce((acc, d) => acc + d.refused, 0);
    const periodUnreachableTotal = periodUnreachableCallback + periodUnreachableAuto;
    const periodLosses = periodRefused + periodUnreachableTotal;
    const periodTotalCalls = periodSaved + periodLosses;
    const conversionPct =
      periodTotalCalls > 0 ? Math.round((periodSaved / periodTotalCalls) * 100) : 0;
    return {
      periodSaved,
      periodMnp,
      periodCallback,
      periodAuto,
      periodRefused,
      periodUnreachableTotal,
      periodLosses,
      periodTotalCalls,
      conversionPct,
    };
  }, [
    chartData,
    effectiveDataScope,
    records,
    departmentRecords,
    departmentPackages,
    selectedGroupFilter,
    selectedOperatorFilter,
    startDate,
    endDate,
    chartPeriod,
    stats,
  ]);

  // Закрытие выпадашки скачивания по клику вне
  useEffect(() => {
    if (!isDownloadDropdownOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (downloadMenuRef.current && !downloadMenuRef.current.contains(e.target as Node)) {
        setIsDownloadDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isDownloadDropdownOpen]);

  // Закрытие выпадающего списка таблиц в капсуле по клику вне
  useEffect(() => {
    if (!isTableDropdownOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (tableDropdownRef.current && !tableDropdownRef.current.contains(e.target as Node)) {
        setIsTableDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isTableDropdownOpen]);

  const activeColumnsList = TABLE_COLUMNS.filter((c) =>
    c.id === 'operator'
      ? visibleColumns.operator || (effectiveIsSupervisor && effectiveDataScope === 'department')
      : visibleColumns[c.id]
  );
  const totalActiveColsWeight = Math.max(
    1,
    activeColumnsList.reduce((acc, c) => acc + colWidths[c.id], 0)
  );

  // Для сырого журнала (Таблица 1) обычный эксперт видит строго только свои записи (без чужих номеров и ссылок)
  const rawLogDateFilteredRecords = useMemo<ShiftHistoryRecord[]>(() => {
    if (effectiveIsSupervisor) {
      return dateFilteredRecords;
    }
    return records
      .filter((r) => r.shareDirection !== 'received')
      .filter((r) => {
        const parsed =
          parseDateRu(r.date) || (r.timestamp ? startOfDay(new Date(r.timestamp)) : null);
        if (!parsed) return true;
        return isWithinDateRangeInclusive(parsed, startDate, endDate);
      });
  }, [effectiveIsSupervisor, dateFilteredRecords, records, startDate, endDate]);

  // 2. Фильтрация по строке поиска
  const q = searchQuery.trim().toLowerCase();
  const filteredRecords = q
    ? rawLogDateFilteredRecords.filter((r) => {
        const visiblePhone = getDisplayPhoneForViewer(r).toLowerCase();
        const visibleLink = getDisplayLinkForViewer(r).toLowerCase();
        return (
          visiblePhone.includes(q) ||
          r.city.toLowerCase().includes(q) ||
          r.type.toLowerCase().includes(q) ||
          r.notes.toLowerCase().includes(q) ||
          visibleLink.includes(q) ||
          r.time.toLowerCase().includes(q) ||
          r.date.toLowerCase().includes(q) ||
          (r.operatorName || '').toLowerCase().includes(q) ||
          (r.groupLeaderName || '').toLowerCase().includes(q)
        );
      })
    : rawLogDateFilteredRecords;

  const totalRowCount = Math.max(MIN_DISPLAY_ROWS, filteredRecords.length);
  const displayRows: (ShiftHistoryRecord | null)[] = Array.from(
    { length: totalRowCount },
    (_, idx) => filteredRecords[idx] || null
  );

  const todayLabel = formatDateRu(startDate);
  const verticalDateLabel = filteredRecords[0]?.date || todayLabel;

  // Иерархия РГ -> ВС для фильтрации (включая единый реестр профилей и пакеты из папки)
  const groupHierarchyOptions = useMemo(
    () =>
      buildGroupHierarchyOptions(
        orgAccounts,
        departmentPackages,
        BUILTIN_SAMPLE_EMPLOYEES.map((s) => s.groupLeaderName)
      ),
    [orgAccounts, departmentPackages]
  );

  // Единый список сотрудников для сводных таблиц «День», «Месяц» и «Норма»
  const aggregatedEmployeesList = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        operatorId: string;
        operatorName: string;
        groupLeaderName: string;
        records: ShiftHistoryRecord[];
        todayDate?: string;
        todayStats?: UrmEmployeeStatPackage['todayStats'];
        sampleDaily?: BuiltinSampleEmployee['daily'];
        sampleMonthly?: BuiltinSampleEmployee['monthly'];
        defaultMonthlyPlan?: number;
        defaultIsTrainee?: boolean;
      }
    >();

    // 1. Всегда включаем неудаляемый базовый перечень сотрудников (с учетом фильтра Подгруппа / Сотрудник из окна Фильтров)
    for (const sample of BUILTIN_SAMPLE_EMPLOYEES) {
      if (
        selectedGroupFilter !== 'all' &&
        !matchesGroupHierarchyFilter(
          sample.operatorId,
          sample.groupLeaderName,
          selectedGroupFilter,
          orgAccounts
        )
      ) {
        continue;
      }
      if (selectedOperatorFilter !== 'all' && sample.operatorId !== selectedOperatorFilter) {
        continue;
      }
      map.set(sample.key, {
        key: sample.key,
        operatorId: sample.operatorId,
        operatorName: sample.operatorName,
        groupLeaderName: sample.groupLeaderName,
        records: [],
        sampleDaily: sample.daily,
        sampleMonthly: sample.monthly,
        defaultMonthlyPlan: sample.monthlyPlan,
        defaultIsTrainee: sample.isTrainee,
      });
    }

    // 2. Дополняем / обновляем реальными пакетами из сетевой папки, если они есть
    for (const pkg of departmentPackages) {
      if (
        selectedGroupFilter !== 'all' &&
        !matchesGroupHierarchyFilter(
          pkg.operatorId,
          pkg.groupLeaderName,
          selectedGroupFilter,
          orgAccounts
        )
      ) {
        continue;
      }
      if (selectedOperatorFilter !== 'all' && pkg.operatorId !== selectedOperatorFilter) {
        continue;
      }
      const key = (pkg.operatorId || pkg.operatorName || 'expert').trim().toLowerCase();
      const existing = map.get(key);
      map.set(key, {
        key,
        operatorId: pkg.operatorId || key,
        operatorName: (pkg.operatorName || existing?.operatorName || pkg.operatorId || 'Сотрудник').trim(),
        groupLeaderName: (pkg.groupLeaderName || existing?.groupLeaderName || '').trim(),
        records: (pkg.records || []).filter((r) => r.shareDirection !== 'received'),
        todayDate: pkg.todayDate,
        todayStats: pkg.todayStats,
        sampleDaily: existing?.sampleDaily,
        sampleMonthly: existing?.sampleMonthly,
        defaultMonthlyPlan: existing?.defaultMonthlyPlan,
        defaultIsTrainee: existing?.defaultIsTrainee,
      });
    }

    const searchQ = searchQuery.trim().toLowerCase();
    const list = Array.from(map.values());
    if (!searchQ) return list;
    return list.filter(
      (emp) =>
        emp.operatorName.toLowerCase().includes(searchQ) ||
        emp.operatorId.toLowerCase().includes(searchQ)
    );
  }, [
    departmentPackages,
    selectedGroupFilter,
    selectedOperatorFilter,
    orgAccounts,
    searchQuery,
  ]);

  // Строки таблицы «День» (Сводка за выбранный день / период)
  const dailySummaryData = useMemo(() => {
    const isSingleToday =
      isSameDay(startDate, endDate) && formatDateRu(startDate) === formatDateRu(new Date());

    const rows = aggregatedEmployeesList.map((emp) => {
      const periodRecs = emp.records.filter((r) => {
        const parsed = parseDateRu(r.date);
        if (!parsed) return true;
        return isWithinDateRangeInclusive(parsed, startDate, endDate);
      });

      let saved = periodRecs.filter(
        (r) =>
          r.type === 'MNP' ||
          r.type === 'По времени' ||
          (r.type as string) === 'По просьбе' ||
          r.type === 'АВТО'
      ).length;
      let refused = periodRecs.filter((r) => r.type === 'Отказ').length;
      let unreachable = periodRecs.filter(
        (r) => r.type === 'Недозвон (По времени)' || r.type === 'Недозвон (Авто)'
      ).length;
      let processed = saved + refused + unreachable;

      if (
        isSingleToday &&
        emp.todayStats &&
        emp.todayDate === formatDateRu(startDate) &&
        processed === 0 &&
        emp.todayStats.totalCalls > 0
      ) {
        saved = emp.todayStats.savedCount || 0;
        refused = emp.todayStats.refusedCount || 0;
        unreachable = emp.todayStats.unreachableCount || 0;
        processed = Math.max(emp.todayStats.totalCalls || 0, saved + refused + unreachable);
      }

      if (processed === 0 && emp.sampleDaily) {
        processed = emp.sampleDaily.processed;
        saved = emp.sampleDaily.saved;
        refused = emp.sampleDaily.refused;
      }

      let readySeconds = 0;
      if (isSingleToday && emp.todayStats && emp.todayStats.readyTimeSeconds !== undefined) {
        readySeconds = emp.todayStats.readyTimeSeconds;
      } else {
        const recWithReady = periodRecs.find((r) => typeof r.readyTimeSeconds === 'number' && r.readyTimeSeconds > 0);
        if (recWithReady && recWithReady.readyTimeSeconds) {
          readySeconds = recWithReady.readyTimeSeconds;
        }
      }
      if (
        readySeconds === 0 &&
        stats?.readyTimeSeconds &&
        urmConfig.operatorId &&
        emp.operatorId.toLowerCase() === urmConfig.operatorId.trim().toLowerCase()
      ) {
        readySeconds = stats.readyTimeSeconds;
      }
      if (readySeconds === 0 && emp.sampleDaily) {
        readySeconds = emp.sampleDaily.readySeconds ?? Math.min(28800, emp.sampleDaily.processed * 340 + 5400);
      }

      const conversionPct = processed > 0 ? (saved / processed) * 100 : 0;
      const unsaved = Math.max(0, processed - saved);
      const refusedSharePct = unsaved > 0 ? (refused / unsaved) * 100 : null;
      const override = groupKpiTargets.employees[emp.key];
      const isTrainee =
        override !== undefined ? Boolean(override.isTrainee) : Boolean(emp.defaultIsTrainee);
      const level = evaluateConversionLevel(conversionPct, isTrainee, groupKpiTargets);

      return {
        key: emp.key,
        operatorName: emp.operatorName,
        processed,
        saved,
        refused,
        conversionPct,
        refusedSharePct,
        readySeconds,
        isTrainee,
        level,
      };
    });

    const sorted = [...rows].sort((a, b) => {
      let cmp = 0;
      if (dailySortKey === 'name') {
        cmp = a.operatorName.localeCompare(b.operatorName, 'ru');
      } else if (dailySortKey === 'processed') {
        cmp = a.processed - b.processed;
      } else if (dailySortKey === 'saved') {
        cmp = a.saved - b.saved;
      } else if (dailySortKey === 'conversion') {
        cmp = a.conversionPct - b.conversionPct;
      } else if (dailySortKey === 'refusedShare') {
        cmp = (a.refusedSharePct ?? -1) - (b.refusedSharePct ?? -1);
      } else if (dailySortKey === 'ready') {
        cmp = a.readySeconds - b.readySeconds;
      }
      return dailySortAsc ? cmp : -cmp;
    });

    const totalProcessed = sorted.reduce((acc, r) => acc + r.processed, 0);
    const totalSaved = sorted.reduce((acc, r) => acc + r.saved, 0);
    const totalRefused = sorted.reduce((acc, r) => acc + r.refused, 0);
    const totalReadySeconds = sorted.reduce((acc, r) => acc + r.readySeconds, 0);
    const totalConversionPct = totalProcessed > 0 ? (totalSaved / totalProcessed) * 100 : 0;
    const totalUnsaved = Math.max(0, totalProcessed - totalSaved);
    const totalRefusedSharePct = totalUnsaved > 0 ? (totalRefused / totalUnsaved) * 100 : null;

    return {
      rows: sorted,
      totalProcessed,
      totalSaved,
      totalConversionPct,
      totalRefusedSharePct,
      totalReadySeconds,
    };
  }, [
    aggregatedEmployeesList,
    startDate,
    endDate,
    groupKpiTargets,
    dailySortKey,
    dailySortAsc,
    stats?.readyTimeSeconds,
    urmConfig.operatorId,
  ]);

  // Строки таблицы «Месяц» (Выполнение месячного плана сохранений и уровня конверсии)
  const monthlyPlanData = useMemo(() => {
    const monthStart = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
    const monthEnd = new Date(startDate.getFullYear(), startDate.getMonth() + 1, 0);

    const rows = aggregatedEmployeesList.map((emp) => {
      const monthRecs = emp.records.filter((r) => {
        const parsed = parseDateRu(r.date);
        if (!parsed) return true;
        return isWithinDateRangeInclusive(parsed, monthStart, monthEnd);
      });

      let saved = monthRecs.filter(
        (r) =>
          r.type === 'MNP' ||
          r.type === 'По времени' ||
          (r.type as string) === 'По просьбе' ||
          r.type === 'АВТО'
      ).length;
      const refused = monthRecs.filter((r) => r.type === 'Отказ').length;
      const unreachable = monthRecs.filter(
        (r) => r.type === 'Недозвон (По времени)' || r.type === 'Недозвон (Авто)'
      ).length;
      let processed = saved + refused + unreachable;

      if (processed === 0 && emp.sampleMonthly) {
        processed = emp.sampleMonthly.processed;
        saved = emp.sampleMonthly.saved;
      }

      const override = groupKpiTargets.employees[emp.key];
      const monthlyPlan =
        override?.monthlyPlan && override.monthlyPlan > 0
          ? override.monthlyPlan
          : emp.defaultMonthlyPlan || groupKpiTargets.defaultMonthlyPlan || 400;
      const isTrainee =
        override !== undefined ? Boolean(override.isTrainee) : Boolean(emp.defaultIsTrainee);

      const planPct = monthlyPlan > 0 ? Math.round((saved / monthlyPlan) * 100) : 0;
      const conversionPct = processed > 0 ? Math.round((saved / processed) * 100) : 0;
      const level = evaluateConversionLevel(conversionPct, isTrainee, groupKpiTargets);

      return {
        key: emp.key,
        operatorName: emp.operatorName,
        saved,
        processed,
        monthlyPlan,
        planPct,
        conversionPct,
        isTrainee,
        level,
      };
    });

    const sorted = [...rows].sort((a, b) => {
      let cmp = 0;
      if (monthlySortKey === 'name') {
        cmp = a.operatorName.localeCompare(b.operatorName, 'ru');
      } else if (monthlySortKey === 'saved') {
        cmp = a.saved - b.saved;
      } else if (monthlySortKey === 'planPct') {
        cmp = a.planPct - b.planPct;
      } else if (monthlySortKey === 'conversion') {
        cmp = a.conversionPct - b.conversionPct;
      } else if (monthlySortKey === 'level') {
        cmp = KPI_LEVEL_STYLES[a.level].rank - KPI_LEVEL_STYLES[b.level].rank;
      }
      return monthlySortAsc ? cmp : -cmp;
    });

    const totalSaved = sorted.reduce((acc, r) => acc + r.saved, 0);
    const totalProcessed = sorted.reduce((acc, r) => acc + r.processed, 0);
    const totalPlan = sorted.reduce((acc, r) => acc + r.monthlyPlan, 0);
    const totalPlan82 = sorted.reduce((acc, r) => acc + Math.round(r.monthlyPlan * 0.82), 0);
    const totalPlanPct = totalPlan > 0 ? Math.round((totalSaved / totalPlan) * 100) : 0;
    const totalConversionPct =
      totalProcessed > 0 ? Math.round((totalSaved / totalProcessed) * 100) : 0;
    const totalLevel = evaluateConversionLevel(totalConversionPct, false, groupKpiTargets);

    const empCount = Math.max(1, sorted.length);
    const shareTolerancePct =
      (sorted.filter((r) => KPI_LEVEL_STYLES[r.level].rank >= 2).length / empCount) * 100;
    const shareTargetPct =
      (sorted.filter((r) => KPI_LEVEL_STYLES[r.level].rank >= 3).length / empCount) * 100;
    const shareAggressionPct =
      (sorted.filter((r) => KPI_LEVEL_STYLES[r.level].rank === 4).length / empCount) * 100;

    return {
      rows: sorted,
      totalSaved,
      totalPlan,
      totalPlan82,
      totalPlanPct,
      totalConversionPct,
      totalLevel,
      shareTolerancePct,
      shareTargetPct,
      shareAggressionPct,
    };
  }, [
    aggregatedEmployeesList,
    startDate,
    groupKpiTargets,
    monthlySortKey,
    monthlySortAsc,
  ]);

  if (!isOpen) return null;

  // Скачивание активной таблицы в Excel (.csv с UTF-8 BOM)
  const handleDownloadCsv = () => {
    const escapeCsv = (val: string | number | undefined) => {
      const str = String(val ?? '').replace(/"/g, '""');
      return `"${str}"`;
    };

    let lines: string[] = [];
    let fileTag = effectiveDataScope === 'department' ? 'Группа' : 'Смена';

    if (
      effectiveDataScope === 'department' &&
      effectiveGroupTableMode === 'daily_summary'
    ) {
      fileTag = 'Группа_День';
      const headers = ['Сотрудник', 'Обработано', 'Сохранено', 'Конверсия', 'Отказы', 'Реди'];
      lines = [
        headers.map(escapeCsv).join(';'),
        ...dailySummaryData.rows.map((r) =>
          [
            r.operatorName,
            r.processed,
            r.saved,
            formatPctRu(r.conversionPct, 1),
            r.refusedSharePct !== null ? formatPctRu(r.refusedSharePct, 1) : '',
            formatSecondsToHms(r.readySeconds),
          ]
            .map(escapeCsv)
            .join(';')
        ),
        [
          'Итого',
          dailySummaryData.totalProcessed,
          dailySummaryData.totalSaved,
          formatPctRu(dailySummaryData.totalConversionPct, 1),
          dailySummaryData.totalRefusedSharePct !== null
            ? formatPctRu(dailySummaryData.totalRefusedSharePct, 1)
            : '',
          formatSecondsToHms(dailySummaryData.totalReadySeconds),
        ]
          .map(escapeCsv)
          .join(';'),
      ];
    } else if (
      effectiveDataScope === 'department' &&
      effectiveGroupTableMode === 'monthly_plan'
    ) {
      fileTag = 'Группа_Месяц';
      const headers = ['Сотрудник', 'Сохранено', 'План', 'Конверсия', 'Уровень'];
      lines = [
        headers.map(escapeCsv).join(';'),
        ...monthlyPlanData.rows.map((r) =>
          [
            r.operatorName,
            r.saved,
            `${r.planPct}%`,
            `${r.conversionPct}%`,
            KPI_LEVEL_STYLES[r.level].label,
          ]
            .map(escapeCsv)
            .join(';')
        ),
        [
          'Итого',
          monthlyPlanData.totalSaved,
          `${monthlyPlanData.totalPlanPct}%`,
          `${monthlyPlanData.totalConversionPct}%`,
          KPI_LEVEL_STYLES[monthlyPlanData.totalLevel].label,
        ]
          .map(escapeCsv)
          .join(';'),
      ];
    } else if (
      effectiveDataScope === 'department' &&
      effectiveGroupTableMode === 'plans_norm'
    ) {
      fileTag = 'Группа_Норма';
      const headers = ['Сотрудник', '82%', '100%'];
      lines = [
        headers.map(escapeCsv).join(';'),
        ...monthlyPlanData.rows.map((r) => {
          const plan100 = groupKpiTargets.employees[r.key]?.monthlyPlan || r.monthlyPlan;
          const plan82 = Math.round(plan100 * 0.82);
          return [r.operatorName, plan82, plan100].map(escapeCsv).join(';');
        }),
        ['Итого', monthlyPlanData.totalPlan82, monthlyPlanData.totalPlan]
          .map(escapeCsv)
          .join(';'),
      ];
    } else {
      const headers = [
        'Дата',
        'Время',
        'Реди',
        'Сотрудник',
        'РГ / ВС',
        'Номер телефона',
        'Тип',
        'Перезвонов',
        'Город',
        'Ссылка',
        'Заметка',
      ];
      lines = [
        headers.map(escapeCsv).join(';'),
        ...filteredRecords.map((r) =>
          [
            r.date,
            r.time,
            formatSecondsToHms(r.readyTimeSeconds ?? stats?.readyTimeSeconds ?? 0),
            r.operatorName || urmConfig.operatorName || 'Сотрудник',
            r.groupLeaderName || urmConfig.groupLeaderName || '',
            getDisplayPhoneForViewer(r),
            r.type,
            r.attemptCount ?? 0,
            r.city,
            getDisplayLinkForViewer(r),
            r.notes,
          ]
            .map(escapeCsv)
            .join(';')
        ),
      ];
    }

    const csvContent = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `МТС_MNP_${fileTag}_${formatDateRu(startDate)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setIsDownloadDropdownOpen(false);
  };

  const handleCopyLink = (row: ShiftHistoryRecord) => {
    const safeLink = getDisplayLinkForViewer(row);
    const safePhone = getDisplayPhoneForViewer(row);
    const textToCopy = safeLink || safePhone;
    navigator.clipboard.writeText(textToCopy);
    setCopiedRowId(row.id);
    setTimeout(() => {
      setCopiedRowId((prev) => (prev === row.id ? null : prev));
    }, 1500);
  };

  const handleCopyPhone = (row: ShiftHistoryRecord) => {
    const safePhone = getDisplayPhoneForViewer(row);
    navigator.clipboard.writeText(safePhone);
    setCopiedPhoneId(row.id);
    setTimeout(() => {
      setCopiedPhoneId((prev) => (prev === row.id ? null : prev));
    }, 1500);
  };

  const handleConfirmDeletePendingRow = async () => {
    if (!pendingDeleteRow || !effectiveIsSupervisor || isDeletingRow) return;
    setIsDeletingRow(true);
    const targetRow = pendingDeleteRow;
    try {
      if (effectiveDataScope === 'department') {
        const res = await deleteEmployeeRecordInUrmFolder(
          targetRow.id,
          targetRow.operatorId,
          { ...urmConfig, isSupervisorReader: effectiveIsSupervisor }
        );

        setDepartmentRecords((prev) => prev.filter((r) => r.id !== targetRow.id));
        if (res.ok && res.updatedPackage) {
          const updPkg = res.updatedPackage;
          setDepartmentPackages((prev) =>
            prev.map((p) => (p.operatorId === updPkg.operatorId ? updPkg : p))
          );
        } else if (targetRow.operatorId) {
          const moscowMonthKey = moscowTodayIso.slice(0, 7);
          const recIso = recordDateToMoscowIso(targetRow) || moscowTodayIso;
          const recMonthKey = recIso.slice(0, 7);
          const isCountableOutcome =
            !targetRow.deletedByOperator &&
            targetRow.type !== 'Удален' &&
            targetRow.shareDirection !== 'received';

          setDepartmentPackages((prev) =>
            prev.map((p) => {
              if (p.operatorId !== targetRow.operatorId) return p;
              const prefix = `${p.operatorId}__`;
              const rawId = targetRow.id.startsWith(prefix)
                ? targetRow.id.slice(prefix.length)
                : targetRow.id;
              const nextTodayStats = { ...p.todayStats };
              if (
                isCountableOutcome &&
                recMonthKey === moscowMonthKey &&
                p.todayDate &&
                targetRow.date === p.todayDate
              ) {
                nextTodayStats.totalCalls = Math.max(0, (nextTodayStats.totalCalls || 0) - 1);
                if (
                  targetRow.type === 'MNP' ||
                  targetRow.type === 'По времени' ||
                  (targetRow.type as string) === 'По просьбе' ||
                  targetRow.type === 'АВТО'
                ) {
                  nextTodayStats.savedCount = Math.max(0, (nextTodayStats.savedCount || 0) - 1);
                } else if (targetRow.type === 'Отказ') {
                  nextTodayStats.refusedCount = Math.max(0, (nextTodayStats.refusedCount || 0) - 1);
                } else if (
                  targetRow.type === 'Недозвон (По времени)' ||
                  targetRow.type === 'Недозвон (Авто)'
                ) {
                  nextTodayStats.unreachableCount = Math.max(
                    0,
                    (nextTodayStats.unreachableCount || 0) - 1
                  );
                }
              }
              return {
                ...p,
                todayStats: nextTodayStats,
                records: (p.records || []).filter((r) => r.id !== rawId && r.id !== targetRow.id),
              };
            })
          );
        }

        const myOpId = (urmConfig.operatorId || '').trim().toLowerCase();
        const rowOpId = (targetRow.operatorId || '').trim().toLowerCase();
        if (myOpId && rowOpId === myOpId) {
          onDeleteRecord?.(targetRow.id);
        }
      } else {
        onDeleteRecord?.(targetRow.id);
      }
      setPendingDeleteRow(null);
    } finally {
      setIsDeletingRow(false);
    }
  };

  // Перетаскивание границы столбца мышью прямо в шапке таблицы
  const handleStartColumnResize = (colId: ColumnId, minW: number, maxW: number, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = colWidths[colId];
    setActiveDragCol(colId);

    const onPointerMove = (moveEvent: PointerEvent) => {
      const delta = moveEvent.clientX - startX;
      const nextWidth = Math.max(minW, Math.min(maxW, Math.round(startWidth + delta)));
      setColWidths((prev) => ({ ...prev, [colId]: nextWidth }));
    };

    const onPointerUp = () => {
      setActiveDragCol(null);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  const handleSelectPreset = (preset: FilterQuickPreset) => {
    setActivePreset(preset);
    const base = startOfDay(new Date());
    if (preset === 'today') {
      setStartDate(base);
      setEndDate(base);
      setChartPeriod('day');
    } else if (preset === 'yesterday') {
      const yest = new Date(base);
      yest.setDate(yest.getDate() - 1);
      setStartDate(yest);
      setEndDate(yest);
      setChartPeriod('day');
    } else if (preset === 'week') {
      const weekAgo = new Date(base);
      weekAgo.setDate(weekAgo.getDate() - 6);
      setStartDate(weekAgo);
      setEndDate(base);
      setChartPeriod('week');
    } else if (preset === 'month') {
      const monthStart = new Date(base.getFullYear(), base.getMonth(), 1);
      setStartDate(monthStart);
      setEndDate(base);
      setChartPeriod('month');
    }
  };

  const handleOpenCalendar = () => {
    setTempStartDate(startDate);
    setTempEndDate(endDate);
    setCalendarBaseDate(new Date(startDate.getFullYear(), startDate.getMonth(), 1));
    setIsSelectingEnd(false);
    setIsCalendarOpen(true);
  };

  const handleDayClick = (clickedDate: Date) => {
    const day = startOfDay(clickedDate);
    if (!isSelectingEnd) {
      setTempStartDate(day);
      setTempEndDate(day);
      setIsSelectingEnd(true);
    } else {
      if (day.getTime() < tempStartDate.getTime()) {
        setTempStartDate(day);
        setTempEndDate(tempStartDate);
      } else {
        setTempEndDate(day);
      }
      setIsSelectingEnd(false);
    }
  };

  const handleApplyCalendarPeriod = () => {
    setStartDate(tempStartDate);
    setEndDate(tempEndDate);
    setActivePreset('custom');
    const diffDays = Math.round(
      (startOfDay(tempEndDate).getTime() - startOfDay(tempStartDate).getTime()) / 86400000
    );
    if (isSameDay(tempStartDate, tempEndDate)) {
      setChartPeriod('day');
    } else if (diffDays <= 7) {
      setChartPeriod('week');
    } else if (
      tempStartDate.getFullYear() === tempEndDate.getFullYear() &&
      tempStartDate.getMonth() === tempEndDate.getMonth()
    ) {
      setChartPeriod('month');
    } else {
      setChartPeriod('year');
    }
    setIsCalendarOpen(false);
  };

  const handleResetFilters = () => {
    const defaultDay = startOfDay(new Date());
    setActivePreset('today');
    setStartDate(defaultDay);
    setEndDate(defaultDay);
    setChartPeriod('day');
    setSelectedGroupFilter('all');
    setSelectedOperatorFilter('all');
  };

  const shiftCalendarMonths = (deltaMonths: number) => {
    setCalendarBaseDate(
      (prev) => new Date(prev.getFullYear(), prev.getMonth() + deltaMonths, 1)
    );
  };

  const leftMonthYear = calendarBaseDate.getFullYear();
  const leftMonthIndex = calendarBaseDate.getMonth();
  const rightMonthDate = new Date(leftMonthYear, leftMonthIndex + 1, 1);
  const rightMonthYear = rightMonthDate.getFullYear();
  const rightMonthIndex = rightMonthDate.getMonth();

  const leftMonthDays = getMonthGridDays(leftMonthYear, leftMonthIndex);
  const rightMonthDays = getMonthGridDays(rightMonthYear, rightMonthIndex);

  const renderMonthGrid = (days: (Date | null)[], keyPrefix: string) => (
    <div className="w-full font-mts-compact">
      <div className="grid grid-cols-7 gap-x-2 mb-2.5">
        {WEEKDAYS_RU.map((wd) => (
          <div
            key={`${keyPrefix}-wd-${wd}`}
            className="text-center text-[11px] font-semibold text-[#8C95A0] select-none"
          >
            {wd}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-x-2 gap-y-2 justify-items-center">
        {days.map((dateObj, idx) => {
          if (!dateObj) {
            return <div key={`${keyPrefix}-empty-${idx}`} className="w-7 h-7" />;
          }

          const isStart = isSameDay(dateObj, tempStartDate);
          const isEnd = isSameDay(dateObj, tempEndDate);
          const isSingle = isStart && isEnd;
          const isInRange = !isSingle && isBetweenDays(dateObj, tempStartDate, tempEndDate);

          let btnStyles = 'text-[#1D2023] hover:bg-[#F2F3F7] font-medium';
          if (isSingle || isStart) {
            btnStyles = 'bg-[#1D2023] text-white font-bold';
          } else if (isEnd) {
            btnStyles = 'bg-[#FF0023] text-white font-bold';
          } else if (isInRange) {
            btnStyles = 'bg-[#F2F3F7] text-[#1D2023] font-medium';
          }

          return (
            <button
              key={`${keyPrefix}-day-${dateObj.getDate()}`}
              type="button"
              onClick={() => handleDayClick(dateObj)}
              className={`w-7 h-7 rounded-full text-[12px] leading-none font-mts-compact flex items-center justify-center transition-colors cursor-pointer select-none ${btnStyles}`}
            >
              {dateObj.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div
      className="fixed inset-x-0 top-18 bottom-0 z-35 bg-[#F4F5F7] p-2.5 sm:p-4 flex flex-col overscroll-contain animate-in fade-in duration-200"
      role="region"
      aria-label="Статистика группы"
    >
      {/* Основной белый лист страницы: для компактных таблиц (День / Месяц / Норма) сжимается по центру с запасом ширины под шапку */}
      <div
        className={`relative flex-1 ${
          mainView === 'table' &&
          effectiveDataScope === 'department' &&
          effectiveGroupTableMode !== 'log'
            ? 'w-fit min-w-[760px] max-w-full mx-auto'
            : 'w-full'
        } h-full bg-white rounded-3xl border border-[#EBECEF] shadow-mts-card overflow-hidden overscroll-contain flex flex-col transition-all duration-200`}
      >
        {/* ШАПКА СТРАНИЦЫ: Единая чистая строка без красной кнопки «Группа» */}
        <div className="px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-4 border-b border-[#EBECEF]">
          <div className="flex items-center flex-wrap gap-3">
            <h1 className="text-lg sm:text-xl font-black text-[#1D2023] font-mts-extended tracking-tight">
              {effectiveIsSupervisor || effectiveDataScope === 'department'
                ? 'Статистика группы'
                : 'Статистика смены'}
            </h1>

            {/* Единая капсула [ Таблица: ... ⌄ | График ] — пункт «Группа: Журнал» доступен только для РГ / ВС */}
            {(() => {
              const activeTableLabel =
                effectiveDataScope === 'own'
                  ? 'Моя смена'
                  : effectiveGroupTableMode === 'log'
                  ? 'Журнал'
                  : effectiveGroupTableMode === 'daily_summary'
                  ? 'День'
                  : effectiveGroupTableMode === 'monthly_plan'
                  ? 'Месяц'
                  : 'Норма';

              const tableMenuItems: {
                key: string;
                label: string;
                scope: DataScopeMode;
                mode?: GroupTableMode;
                isActive: boolean;
              }[] = [
                {
                  key: 'own',
                  label: 'Моя смена',
                  scope: 'own',
                  isActive: effectiveDataScope === 'own',
                },
                ...(effectiveIsSupervisor
                  ? [
                      {
                        key: 'dept_log',
                        label: 'Группа: Журнал',
                        scope: 'department' as DataScopeMode,
                        mode: 'log' as GroupTableMode,
                        isActive:
                          effectiveDataScope === 'department' && effectiveGroupTableMode === 'log',
                      },
                    ]
                  : []),
                {
                  key: 'dept_daily',
                  label: 'Группа: День',
                  scope: 'department',
                  mode: 'daily_summary',
                  isActive:
                    effectiveDataScope === 'department' &&
                    effectiveGroupTableMode === 'daily_summary',
                },
                {
                  key: 'dept_monthly',
                  label: 'Группа: Месяц',
                  scope: 'department',
                  mode: 'monthly_plan',
                  isActive:
                    effectiveDataScope === 'department' &&
                    effectiveGroupTableMode === 'monthly_plan',
                },
                {
                  key: 'dept_norm',
                  label: 'Группа: Норма',
                  scope: 'department',
                  mode: 'plans_norm',
                  isActive:
                    effectiveDataScope === 'department' && effectiveGroupTableMode === 'plans_norm',
                },
              ];

              return (
                <div ref={tableDropdownRef} className="relative">
                  <div className="inline-flex items-center bg-[#F2F3F7] p-0.5 rounded-full border border-[#E4E7EC]">
                    <button
                      type="button"
                      onClick={() => {
                        if (mainView !== 'table') {
                          setMainView('table');
                          setIsTableDropdownOpen(false);
                        } else {
                          setIsTableDropdownOpen((prev) => !prev);
                        }
                      }}
                      className={`h-8 pl-3.5 pr-2.5 rounded-full text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                        mainView === 'table'
                          ? 'bg-[#1D2023] text-white shadow-2xs'
                          : 'text-[#626C77] hover:text-[#1D2023]'
                      }`}
                    >
                      <TableIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>Таблица: {activeTableLabel}</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 shrink-0 opacity-80 transition-transform duration-150 ${
                          isTableDropdownOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setMainView('chart');
                        setIsTableDropdownOpen(false);
                        if (effectiveDataScope === 'department') {
                          refreshDepartmentFolderStats();
                        }
                      }}
                      className={`h-8 px-3.5 rounded-full text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                        mainView === 'chart'
                          ? 'bg-[#1D2023] text-white shadow-2xs'
                          : 'text-[#626C77] hover:text-[#1D2023]'
                      }`}
                    >
                      <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                      <span>График</span>
                    </button>
                  </div>

                  {isTableDropdownOpen && (
                    <div className="absolute left-0 top-full mt-1.5 z-40 min-w-[205px] bg-white rounded-2xl border border-[#EBECEF] shadow-xl p-1.5 space-y-0.5 animate-in fade-in zoom-in-95 duration-150">
                      {tableMenuItems.map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => {
                            setMainView('table');
                            setDataScope(item.scope);
                            if (item.mode) {
                              setGroupTableMode(item.mode);
                            }
                            if (item.scope === 'department') {
                              refreshDepartmentFolderStats();
                            }
                            setIsTableDropdownOpen(false);
                          }}
                          className={`w-full px-3 py-2 rounded-xl text-left text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                            item.isActive
                              ? 'bg-[#F2F3F7] text-[#1D2023] font-bold'
                              : 'text-[#1D2023] font-medium hover:bg-[#F8F9FB]'
                          }`}
                        >
                          <span className="truncate">{item.label}</span>
                          {item.isActive && <Check className="w-3.5 h-3.5 text-[#1D2023] shrink-0" />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          <div className="flex items-center gap-2 ml-auto">
            {/* Поиск: круглая кнопка-лупа с плавным раскрытием в поле ввода МТС */}
            {mainView === 'table' && (() => {
              const isOpenSearch = isSearchExpanded || Boolean(searchQuery);
              return (
                <div
                  className={`h-10 rounded-full flex items-center overflow-hidden transition-[width,background-color,border-color] duration-200 ease-out ${
                    isOpenSearch
                      ? 'w-44 sm:w-52 bg-white border border-[#0077FF] ring-1 ring-[#0077FF]/30 pl-3.5 pr-1.5 justify-between'
                      : 'w-10 bg-[#F4F5F7] hover:bg-[#EBECEF] border border-transparent justify-center'
                  }`}
                >
                  {isOpenSearch ? (
                    <>
                      <input
                        ref={searchInputRef}
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        onBlur={() => {
                          if (!searchQuery.trim()) {
                            setIsSearchExpanded(false);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            setSearchQuery('');
                            setIsSearchExpanded(false);
                          }
                        }}
                        placeholder="Поиск..."
                        aria-label="Поиск"
                        className="w-full bg-transparent text-xs font-medium text-[#1D2023] placeholder:text-[#8C95A0] focus:outline-none font-mts-compact"
                      />
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setSearchQuery('');
                          setIsSearchExpanded(false);
                        }}
                        aria-label="Очистить и свернуть поиск"
                        className="w-7 h-7 rounded-full hover:bg-[#F4F5F7] text-[#8C95A0] hover:text-[#1D2023] flex items-center justify-center transition-colors shrink-0 cursor-pointer ml-1"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setIsSearchExpanded(true);
                        requestAnimationFrame(() => {
                          searchInputRef.current?.focus();
                        });
                      }}
                      title="Поиск"
                      aria-label="Поиск"
                      className="w-10 h-10 rounded-full text-[#1D2023] flex items-center justify-center cursor-pointer"
                    >
                      <Search className="w-4 h-4 stroke-[1.75]" />
                    </button>
                  )}
                </div>
              );
            })()}

            {/* 1. Кнопка Фильтр (содержит Подгруппу, Сотрудника и Период дат) */}
            <button
              type="button"
              onClick={() => {
                setIsDownloadDropdownOpen(false);
                setIsFilterModalOpen(true);
              }}
              title="Фильтры"
              aria-label="Фильтры"
              className="w-10 h-10 rounded-full bg-[#F4F5F7] hover:bg-[#EBECEF] text-[#1D2023] flex items-center justify-center transition-colors cursor-pointer relative"
            >
              <span className="relative inline-flex items-center justify-center">
                <Filter className="w-4 h-4 stroke-[1.75]" />
                {((effectiveDataScope === 'department' &&
                  (selectedGroupFilter !== 'all' || selectedOperatorFilter !== 'all')) ||
                  activePreset !== 'today' ||
                  !isSameDay(startDate, new Date()) ||
                  !isSameDay(endDate, new Date())) && (
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-full bg-[#E30613] ring-2 ring-white absolute -top-1 -right-1 pointer-events-none"
                  />
                )}
              </span>
            </button>

            {/* 2. Кнопка Скачать */}
            <div ref={downloadMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setIsDownloadDropdownOpen((prev) => !prev)}
                title="Скачать"
                aria-label="Скачать"
                className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  isDownloadDropdownOpen
                    ? 'bg-[#1D2023] text-white'
                    : 'bg-[#F4F5F7] hover:bg-[#EBECEF] text-[#1D2023]'
                }`}
              >
                <Download className="w-4 h-4 stroke-[1.75]" />
              </button>

              {isDownloadDropdownOpen && (
                <div className="absolute right-0 top-12 z-30 w-64 bg-white rounded-2xl border border-[#EBECEF] shadow-xl p-2 animate-in fade-in zoom-in-95 duration-150">
                  <button
                    type="button"
                    onClick={handleDownloadCsv}
                    className="w-full px-3.5 py-2.5 rounded-xl hover:bg-[#F5F6F8] flex items-center gap-3 text-left transition-colors cursor-pointer"
                  >
                    <span className="w-5 h-5 flex items-center justify-center text-[#109E59] shrink-0">
                      <svg
                        viewBox="0 0 24 24"
                        className="w-5 h-5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                        <polyline points="14 2 14 8 20 8" />
                        <line x1="8" y1="13" x2="10" y2="13" />
                        <line x1="14" y1="13" x2="16" y2="13" />
                        <line x1="8" y1="17" x2="10" y2="17" />
                        <line x1="14" y1="17" x2="16" y2="17" />
                      </svg>
                    </span>
                    <span className="text-[13px] font-semibold text-[#1D2023] font-mts-compact whitespace-nowrap">
                      Скачать Excel (.csv UTF-8)
                    </span>
                  </button>
                </div>
              )}
            </div>

            {/* 3. Кнопка Опции и настройки */}
            <button
              type="button"
              onClick={() => {
                setIsDownloadDropdownOpen(false);
                setIsOptionsModalOpen(true);
              }}
              title="Настройки столбцов"
              aria-label="Настройки столбцов"
              className="w-10 h-10 rounded-full bg-[#F4F5F7] hover:bg-[#EBECEF] text-[#1D2023] flex items-center justify-center transition-colors cursor-pointer relative"
            >
              <Settings className="w-4 h-4 stroke-[1.75]" />
            </button>

            {/* 4. Кнопка закрытия страницы в едином стиле */}
            <button
              type="button"
              onClick={onClose}
              title="Закрыть"
              aria-label="Закрыть окно"
              className="w-10 h-10 rounded-full bg-[#F4F5F7] hover:bg-[#EBECEF] text-[#1D2023] flex items-center justify-center transition-colors cursor-pointer group"
            >
              <Plus className="w-4 h-4 stroke-[1.75] transition-transform duration-500 ease-in-out group-hover:rotate-360" />
            </button>
          </div>
        </div>

        {/* РАБОЧАЯ ОБЛАСТЬ */}
        <div className="flex-1 w-full bg-white overflow-hidden flex flex-col">
          {mainView === 'table' ? (
            effectiveDataScope === 'department' &&
            effectiveGroupTableMode === 'daily_summary' ? (
              /* ТАБЛИЦА 2: СВОДКА ЗА ДЕНЬ (Только для Администратора) */
              <div className="flex-1 bg-white overflow-y-auto overflow-x-auto overscroll-contain font-mts-compact">
                <table className="w-full min-w-[740px] border-collapse text-left font-mts-compact">
                  <thead>
                    <tr className="bg-[#2F343A] text-white border-b border-[#2F343A]">
                      <th
                        colSpan={6}
                        className="h-7 px-4 text-center text-xs font-bold tracking-wide tabular-nums"
                      >
                        {isSameDay(startDate, endDate)
                          ? formatDateRu(startDate)
                          : `${formatDateRu(startDate)} — ${formatDateRu(endDate)}`}
                      </th>
                    </tr>
                    <tr className="bg-[#F2F3F7] border-b border-[#D5D8DD]">
                      {(
                        [
                          { key: 'name', label: 'Сотрудник', align: 'left' },
                          { key: 'processed', label: 'Обработано', align: 'center' },
                          { key: 'saved', label: 'Сохранено', align: 'center' },
                          { key: 'conversion', label: 'Конверсия', align: 'center' },
                          { key: 'refusedShare', label: 'Отказы', align: 'center' },
                          { key: 'ready', label: 'Реди', align: 'center' },
                        ] as const
                      ).map((col) => (
                        <th
                          key={col.key}
                          scope="col"
                          onClick={() => {
                            if (dailySortKey === col.key) {
                              setDailySortAsc((p) => !p);
                            } else {
                              setDailySortKey(col.key);
                              setDailySortAsc(col.key === 'name');
                            }
                          }}
                          className={`h-8 px-4 text-xs font-semibold text-[#4E5761] border-r border-[#DFE2E8] last:border-r-0 select-none cursor-pointer hover:bg-[#E7E9EF] transition-colors whitespace-nowrap ${
                            col.align === 'center' ? 'text-center' : 'text-left'
                          }`}
                        >
                          <div
                            className={`flex items-center gap-1.5 ${
                              col.align === 'center' ? 'justify-center' : 'justify-between'
                            }`}
                          >
                            <span>{col.label}</span>
                            <span className="text-[#8C95A0] shrink-0 flex items-center" aria-hidden="true">
                              <svg
                                viewBox="0 0 14 14"
                                className="w-3.5 h-3.5"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.25"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <path d="M4.5 10.5V3.5M4.5 3.5L2.5 5.5M4.5 3.5L6.5 5.5" />
                                <path d="M9.5 3.5V10.5M9.5 10.5L7.5 8.5M9.5 10.5L11.5 8.5" />
                              </svg>
                            </span>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {dailySummaryData.rows.map((row) => {
                      const levelStyle = KPI_LEVEL_STYLES[row.level];
                      return (
                        <tr
                          key={row.key}
                          className="h-8 border-b border-[#DFE2E8] hover:bg-[#F8F9FB] transition-colors"
                        >
                          <td className="px-4 text-xs font-medium text-[#1D2023] border-r border-[#DFE2E8] whitespace-nowrap">
                            <div className="flex items-center justify-between gap-4">
                              <span>{row.operatorName}</span>
                              {row.isTrainee && (
                                <span className="text-[11px] font-normal text-[#8C95A0] shrink-0">
                                  Стажёр
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 text-center text-xs font-medium text-[#1D2023] border-r border-[#DFE2E8] tabular-nums whitespace-nowrap">
                            {row.processed}
                          </td>
                          <td className="px-4 text-center text-xs font-medium text-[#1D2023] border-r border-[#DFE2E8] tabular-nums whitespace-nowrap">
                            {row.saved}
                          </td>
                          <td
                            className={`px-4 text-center text-xs border-r border-[#DFE2E8] tabular-nums whitespace-nowrap ${levelStyle.cellClass}`}
                          >
                            {formatPctRu(row.conversionPct, 1)}
                          </td>
                          <td className="px-4 text-center text-xs font-medium text-[#1D2023] border-r border-[#DFE2E8] tabular-nums whitespace-nowrap">
                            {row.refusedSharePct !== null ? formatPctRu(row.refusedSharePct, 1) : ''}
                          </td>
                          <td className="px-4 text-center text-xs font-medium text-[#1D2023] tabular-nums whitespace-nowrap">
                            {formatSecondsToHms(row.readySeconds)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="h-8 bg-[#2F343A] text-white border-t border-[#2F343A]">
                      <td className="px-4 text-xs font-bold border-r border-[#454C54] whitespace-nowrap">
                        Итого
                      </td>
                      <td className="px-4 text-center text-xs font-bold border-r border-[#454C54] tabular-nums whitespace-nowrap">
                        {dailySummaryData.totalProcessed}
                      </td>
                      <td className="px-4 text-center text-xs font-bold border-r border-[#454C54] tabular-nums whitespace-nowrap">
                        {dailySummaryData.totalSaved}
                      </td>
                      <td className="px-4 text-center text-xs font-bold border-r border-[#454C54] tabular-nums whitespace-nowrap">
                        {formatPctRu(dailySummaryData.totalConversionPct, 1)}
                      </td>
                      <td className="px-4 text-center text-xs font-bold border-r border-[#454C54] tabular-nums whitespace-nowrap">
                        {dailySummaryData.totalRefusedSharePct !== null
                          ? formatPctRu(dailySummaryData.totalRefusedSharePct, 1)
                          : ''}
                      </td>
                      <td className="px-4 text-center text-xs font-bold tabular-nums whitespace-nowrap">
                        {formatSecondsToHms(dailySummaryData.totalReadySeconds)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : effectiveDataScope === 'department' &&
              effectiveGroupTableMode === 'monthly_plan' ? (
              /* ТАБЛИЦА 3: ПЛАН МЕСЯЦА (Только для Администратора) */
              <div className="flex-1 bg-white overflow-y-auto overflow-x-auto overscroll-contain font-mts-compact">
                {/* Компактная сводка выполнения нормативов по группе в спокойном стиле МТС */}
                <div className="px-4 py-2 bg-white border-b border-[#EBECEF] flex flex-wrap items-center justify-between gap-3 text-xs">
                  <span className="font-semibold text-[#626C77]">Выполнение по группе</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 bg-[#F4F5F7] text-[#1D2023] rounded-full px-3 py-1 text-xs font-medium tabular-nums">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#D97706] shrink-0" />
                      <span>Доп {formatPctRu(monthlyPlanData.shareTolerancePct, 1)}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 bg-[#F4F5F7] text-[#1D2023] rounded-full px-3 py-1 text-xs font-medium tabular-nums">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A] shrink-0" />
                      <span>Цель {formatPctRu(monthlyPlanData.shareTargetPct, 1)}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 bg-[#F4F5F7] text-[#1D2023] rounded-full px-3 py-1 text-xs font-medium tabular-nums">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB] shrink-0" />
                      <span>Агр {formatPctRu(monthlyPlanData.shareAggressionPct, 1)}</span>
                    </span>
                  </div>
                </div>

                <table className="w-full min-w-[680px] border-collapse text-left font-mts-compact">
                  <thead>
                    <tr className="bg-[#F2F3F7] border-b border-[#D5D8DD]">
                      {(
                        [
                          { key: 'name', label: 'Сотрудник', align: 'left' },
                          { key: 'saved', label: 'Сохранено', align: 'center' },
                          { key: 'planPct', label: 'План', align: 'center' },
                          { key: 'conversion', label: 'Конверсия', align: 'center' },
                          { key: 'level', label: 'Уровень', align: 'center' },
                        ] as const
                      ).map((col) => (
                        <th
                          key={col.key}
                          scope="col"
                          onClick={() => {
                            if (monthlySortKey === col.key) {
                              setMonthlySortAsc((p) => !p);
                            } else {
                              setMonthlySortKey(col.key);
                              setMonthlySortAsc(col.key === 'name');
                            }
                          }}
                          className={`h-8 px-4 text-xs font-semibold text-[#4E5761] border-r border-[#DFE2E8] last:border-r-0 select-none cursor-pointer hover:bg-[#E7E9EF] transition-colors whitespace-nowrap ${
                            col.align === 'center' ? 'text-center' : 'text-left'
                          }`}
                        >
                          <div
                            className={`flex items-center gap-1.5 ${
                              col.align === 'center' ? 'justify-center' : 'justify-between'
                            }`}
                          >
                            <span>{col.label}</span>
                            <span className="text-[#8C95A0] shrink-0 flex items-center" aria-hidden="true">
                              <svg
                                viewBox="0 0 14 14"
                                className="w-3.5 h-3.5"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.25"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <path d="M4.5 10.5V3.5M4.5 3.5L2.5 5.5M4.5 3.5L6.5 5.5" />
                                <path d="M9.5 3.5V10.5M9.5 10.5L7.5 8.5M9.5 10.5L11.5 8.5" />
                              </svg>
                            </span>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {monthlyPlanData.rows.map((row) => {
                      const levelStyle = KPI_LEVEL_STYLES[row.level];
                      const planStyle = getPlanCompletionCellClass(row.planPct);
                      return (
                        <tr
                          key={row.key}
                          className="h-8 border-b border-[#DFE2E8] hover:bg-[#F8F9FB] transition-colors"
                        >
                          <td className="px-4 text-xs font-medium text-[#1D2023] border-r border-[#DFE2E8] whitespace-nowrap">
                            <div className="flex items-center justify-between gap-4">
                              <span>{row.operatorName}</span>
                              {row.isTrainee && (
                                <span className="text-[11px] font-normal text-[#8C95A0] shrink-0">
                                  Стажёр
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 text-center text-xs font-medium text-[#1D2023] border-r border-[#DFE2E8] tabular-nums whitespace-nowrap">
                            {row.saved}
                          </td>
                          <td
                            className={`px-4 text-center text-xs border-r border-[#DFE2E8] tabular-nums whitespace-nowrap ${planStyle}`}
                          >
                            {row.planPct}%
                          </td>
                          <td
                            className={`px-4 text-center text-xs border-r border-[#DFE2E8] tabular-nums whitespace-nowrap ${levelStyle.cellClass}`}
                          >
                            {row.conversionPct}%
                          </td>
                          <td
                            className={`px-4 text-center text-xs tabular-nums whitespace-nowrap ${levelStyle.cellClass}`}
                          >
                            {levelStyle.label}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="h-8 bg-[#F2F3F7] border-t-2 border-[#C8CDD5]">
                      <td className="px-4 text-xs font-bold text-[#1D2023] border-r border-[#DFE2E8] whitespace-nowrap">
                        Итого
                      </td>
                      <td className="px-4 text-center text-xs font-bold text-[#1D2023] border-r border-[#DFE2E8] tabular-nums whitespace-nowrap">
                        {monthlyPlanData.totalSaved}
                      </td>
                      <td className="px-4 text-center text-xs font-bold text-[#1D2023] border-r border-[#DFE2E8] tabular-nums whitespace-nowrap">
                        {monthlyPlanData.totalPlanPct}%
                      </td>
                      <td className="px-4 text-center text-xs font-bold text-[#1D2023] border-r border-[#DFE2E8] tabular-nums whitespace-nowrap">
                        {monthlyPlanData.totalConversionPct}%
                      </td>
                      <td className="px-4 text-center text-xs font-bold text-[#1D2023] whitespace-nowrap">
                        {KPI_LEVEL_STYLES[monthlyPlanData.totalLevel].label}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : effectiveDataScope === 'department' &&
              effectiveGroupTableMode === 'plans_norm' ? (
              /* ТАБЛИЦА 4: НОРМА НА МЕСЯЦ — АНОНС 82% И 100% (Только для руководителей РГ / ВС) */
              <div className="flex-1 bg-white overflow-y-auto overflow-x-auto overscroll-contain font-mts-compact">
                {/* Шапка ежемесячных порогов конверсии (Штат / Стажёры) в чистом контрастном стиле */}
                <div className="px-4 py-2.5 bg-white border-b border-[#EBECEF] flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-3">
                    {(
                      [
                        { section: 'regular' as const, title: 'Штат:' },
                        { section: 'trainee' as const, title: 'Стажёры:' },
                      ] as const
                    ).map((group) => (
                      <div
                        key={group.section}
                        className="inline-flex flex-wrap items-center gap-3 px-3.5 py-1.5 rounded-xl bg-[#F4F5F7] border border-[#E2E5E9] text-xs"
                      >
                        <span className="font-bold text-[#1D2023]">{group.title}</span>
                        <div className="inline-flex flex-wrap items-center gap-2">
                          {(
                            [
                              { field: 'tolerance', label: 'Доп', dotCls: 'bg-[#D97706]' },
                              { field: 'target', label: 'Цель', dotCls: 'bg-[#16A34A]' },
                              { field: 'aggression', label: 'Агр', dotCls: 'bg-[#2563EB]' },
                            ] as const
                          ).map((item, idx) => (
                            <React.Fragment key={`${group.section}-bar-${item.field}`}>
                              {idx > 0 && (
                                <span className="text-[#CBD5E1] select-none" aria-hidden="true">
                                  ·
                                </span>
                              )}
                              {effectiveIsSupervisor ? (
                                <label className="inline-flex items-center gap-1.5 tabular-nums cursor-text">
                                  <span className="text-[#626C77] font-medium">{item.label}</span>
                                  <span className={`w-2 h-2 rounded-full shrink-0 ${item.dotCls}`} />
                                  <span className="inline-flex items-center rounded-md bg-white/80 focus-within:bg-white border border-transparent focus-within:border-[#0077FF] focus-within:ring-1 focus-within:ring-[#0077FF]/30 px-1 py-0.5 transition-all">
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      maxLength={3}
                                      value={getNormNumericInputValue(
                                        `${group.section}:${item.field}`,
                                        groupKpiTargets[group.section][item.field]
                                      )}
                                      onChange={(e) =>
                                        handleNormThresholdChange(
                                          group.section,
                                          item.field,
                                          e.target.value
                                        )
                                      }
                                      onBlur={() =>
                                        handleNormThresholdBlur(group.section, item.field)
                                      }
                                      className="w-7 bg-transparent text-right text-xs font-bold text-[#1D2023] tabular-nums focus:outline-none"
                                    />
                                    <span className="text-[#1D2023] font-bold">%</span>
                                  </span>
                                </label>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 tabular-nums">
                                  <span className="text-[#626C77] font-medium">{item.label}</span>
                                  <span className={`w-2 h-2 rounded-full shrink-0 ${item.dotCls}`} />
                                  <span className="text-[#1D2023] font-bold">
                                    {groupKpiTargets[group.section][item.field]}%
                                  </span>
                                </span>
                              )}
                            </React.Fragment>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>

                  {effectiveIsSupervisor && (
                    <div className="flex items-center ml-auto">
                      <button
                        type="button"
                        disabled={(!hasUnsavedNormChanges && !justSavedNorm) || isSavingNorm}
                        onClick={handleSaveAndPublishNormTargets}
                        className={`h-8 px-3.5 rounded-lg text-xs font-bold flex items-center justify-center transition-colors ${
                          justSavedNorm
                            ? 'bg-[#DCFCE7] text-[#166534] border border-[#BBF7D0] cursor-default'
                            : hasUnsavedNormChanges
                            ? 'bg-[#0077FF] hover:bg-[#0066DD] text-white shadow-2xs cursor-pointer disabled:opacity-70'
                            : 'bg-[#F4F5F7] text-[#8C95A0] border border-[#E2E5E9] cursor-not-allowed'
                        }`}
                      >
                        <span>
                          {justSavedNorm
                            ? 'Сохранено ✓'
                            : isSavingNorm
                            ? 'Сохранение...'
                            : 'Сохранить'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>

                <table className="w-full min-w-[580px] border-collapse text-left font-mts-compact">
                  <thead>
                    <tr className="bg-[#F2F3F7] border-b border-[#D5D8DD]">
                      <th className="h-8 px-4 text-xs font-semibold text-[#4E5761] border-r border-[#DFE2E8] whitespace-nowrap">
                        Сотрудник
                      </th>
                      <th className="h-8 px-5 text-center text-xs font-semibold text-[#4E5761] border-r border-[#DFE2E8] whitespace-nowrap">
                        82%
                      </th>
                      <th
                        className={`h-8 px-5 text-center text-xs font-semibold text-[#4E5761] whitespace-nowrap ${
                          effectiveIsSupervisor ? 'border-r border-[#DFE2E8]' : ''
                        }`}
                      >
                        100%
                      </th>
                      {effectiveIsSupervisor && (
                        <th className="h-8 px-4 text-center text-xs font-semibold text-[#4E5761] whitespace-nowrap">
                          Шкала
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {monthlyPlanData.rows.map((row) => {
                      const currentOverride = groupKpiTargets.employees[row.key] || {
                        monthlyPlan: row.monthlyPlan,
                        isTrainee: row.isTrainee,
                      };
                      const plan100 = currentOverride.monthlyPlan;
                      const plan82 = Math.round(plan100 * 0.82);
                      return (
                        <tr
                          key={row.key}
                          className="h-8 border-b border-[#DFE2E8] hover:bg-[#F8F9FB] transition-colors"
                        >
                          <td className="px-4 text-xs font-medium text-[#1D2023] border-r border-[#DFE2E8] whitespace-nowrap">
                            <div className="flex items-center justify-between gap-4">
                              <span>{row.operatorName}</span>
                              {!effectiveIsSupervisor && currentOverride.isTrainee && (
                                <span className="text-[11px] font-normal text-[#8C95A0] shrink-0">
                                  Стажёр
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-5 text-center text-xs font-semibold bg-[#FFE699] text-[#664D03] border-r border-[#DFE2E8] tabular-nums whitespace-nowrap">
                            {plan82}
                          </td>
                          <td
                            className={`px-4 text-center text-xs font-semibold bg-[#B7E4C7] text-[#0F5132] tabular-nums whitespace-nowrap ${
                              effectiveIsSupervisor ? 'border-r border-[#DFE2E8]' : ''
                            }`}
                          >
                            {effectiveIsSupervisor ? (
                              <input
                                type="text"
                                inputMode="numeric"
                                maxLength={5}
                                value={getNormNumericInputValue(`plan:${row.key}`, plan100)}
                                onChange={(e) =>
                                  handleNormPlanChange(row.key, currentOverride, e.target.value)
                                }
                                onBlur={() => handleNormPlanBlur(row.key, currentOverride)}
                                className="w-20 h-6 px-2 rounded-md bg-white/95 focus:bg-white border border-[#D5D8DD] focus:border-[#0077FF] focus:ring-1 focus:ring-[#0077FF]/30 text-center text-xs font-bold text-[#1D2023] tabular-nums focus:outline-none transition-all"
                              />
                            ) : (
                              plan100
                            )}
                          </td>
                          {effectiveIsSupervisor && (
                            <td className="px-3 text-center whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => {
                                  updateNormTargetsDraft({
                                    ...groupKpiTargets,
                                    employees: {
                                      ...groupKpiTargets.employees,
                                      [row.key]: {
                                        ...currentOverride,
                                        isTrainee: !currentOverride.isTrainee,
                                      },
                                    },
                                  });
                                }}
                                className={`h-6 px-2.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                                  currentOverride.isTrainee
                                    ? 'bg-[#1D2023] text-white'
                                    : 'bg-[#F2F3F7] text-[#626C77] hover:text-[#1D2023]'
                                }`}
                              >
                                {currentOverride.isTrainee ? 'Стажёр' : 'Штат'}
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="h-8 bg-[#F2F3F7] border-t-2 border-[#C8CDD5]">
                      <td className="px-4 text-xs font-bold text-[#1D2023] border-r border-[#DFE2E8] whitespace-nowrap">
                        Итого
                      </td>
                      <td className="px-5 text-center text-xs font-bold text-[#1D2023] border-r border-[#DFE2E8] tabular-nums whitespace-nowrap">
                        {monthlyPlanData.totalPlan82}
                      </td>
                      <td
                        className={`px-5 text-center text-xs font-bold text-[#1D2023] tabular-nums whitespace-nowrap ${
                          effectiveIsSupervisor ? 'border-r border-[#DFE2E8]' : ''
                        }`}
                      >
                        {monthlyPlanData.totalPlan}
                      </td>
                      {effectiveIsSupervisor && <td className="px-3" />}
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : (
              /* ТАБЛИЦА 1: 100% ПОЛНОЭКРАННЫЙ ЖУРНАЛ ЗАПИСЕЙ */
            <div className="flex-1 w-full h-full bg-white overflow-y-auto overflow-x-auto overscroll-contain font-mts-compact">
              <table className="w-full border-collapse table-fixed text-left font-mts-compact">
                <colgroup>
                  {activeColumnsList.map((col) => (
                    <col
                      key={`col-${col.id}`}
                      style={{
                        width: `${((colWidths[col.id] / totalActiveColsWeight) * 100).toFixed(3)}%`,
                      }}
                    />
                  ))}
                </colgroup>
                <thead>
                  <tr className="bg-[#F8F9FB] border-b border-[#EBECEF]">
                    {activeColumnsList.map((col) => (
                      <th
                        key={col.id}
                        scope="col"
                        className={`relative group h-9 ${
                          col.hideSort ? 'px-1.5 text-center' : 'px-2.5'
                        } text-xs font-medium text-[#656F7D] border-r border-[#EBECEF] last:border-r-0 select-none`}
                      >
                        <div
                          className={`flex items-center ${
                            col.hideSort ? 'justify-center' : 'justify-between'
                          } gap-1`}
                        >
                          <span className="truncate">{col.label}</span>
                          {!col.hideSort && (
                            <span className="text-[#9AA3AF] shrink-0 flex items-center" aria-hidden="true">
                              <svg
                                viewBox="0 0 14 14"
                                className="w-3.5 h-3.5"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.25"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <path d="M4.5 10.5V3.5M4.5 3.5L2.5 5.5M4.5 3.5L6.5 5.5" />
                                <path d="M9.5 3.5V10.5M9.5 10.5L7.5 8.5M9.5 10.5L11.5 8.5" />
                              </svg>
                            </span>
                          )}
                        </div>

                        <div
                          onPointerDown={(e) =>
                            handleStartColumnResize(col.id, col.minWidth, col.maxWidth, e)
                          }
                          title={`Тяните, чтобы изменить ширину «${col.label}»`}
                          className="absolute top-0 -right-1.5 bottom-0 w-3 z-20 cursor-col-resize flex items-center justify-center group/resizer"
                        >
                          <span
                            className={`w-0.5 h-5 rounded-full transition-colors ${
                              activeDragCol === col.id
                                ? 'bg-[#FF0023]'
                                : 'bg-transparent group-hover/resizer:bg-[#9AA3AF]'
                            }`}
                          />
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {displayRows.map((row, rowIndex) => (
                    <tr
                      key={row ? row.id : `empty-shift-row-${rowIndex}`}
                      className="h-10 bg-white hover:bg-[#FAFBFD] border-b border-[#EEF0F4] transition-colors"
                    >
                      {activeColumnsList.map((col) => {
                        if (col.id === 'date') {
                          const rowDateLabel = row?.date || verticalDateLabel;
                          const prevDateLabel =
                            rowIndex > 0
                              ? displayRows[rowIndex - 1]?.date || verticalDateLabel
                              : null;
                          if (rowIndex > 0 && rowDateLabel === prevDateLabel) {
                            return null;
                          }
                          let groupSpan = 1;
                          for (let k = rowIndex + 1; k < displayRows.length; k++) {
                            const nextLabel = displayRows[k]?.date || verticalDateLabel;
                            if (nextLabel === rowDateLabel) {
                              groupSpan++;
                            } else {
                              break;
                            }
                          }
                          return (
                            <td
                              key={`cell-${rowIndex}-${col.id}`}
                              rowSpan={groupSpan}
                              className="px-1.5 py-3 text-xs font-bold text-[#1D2023] bg-white border-r border-[#EEF0F4] align-middle text-center font-mts-compact"
                            >
                              <div className="inline-flex items-center justify-center [writing-mode:vertical-rl] rotate-180 font-bold tracking-wide select-none font-mts-compact">
                                {rowDateLabel}
                              </div>
                            </td>
                          );
                        }

                        if (col.id === 'time') {
                          return (
                            <td
                              key={`cell-${rowIndex}-${col.id}`}
                              className="px-2.5 py-1.5 text-xs font-semibold text-[#1D2023] border-r border-[#EEF0F4] align-middle font-mts-compact"
                            >
                              {row ? row.time : ''}
                            </td>
                          );
                        }

                        if (col.id === 'ready') {
                          const rowReadySec = row
                            ? row.readyTimeSeconds ?? stats?.readyTimeSeconds ?? 0
                            : rowIndex === 0 && (stats?.readyTimeSeconds || 0) > 0
                            ? stats?.readyTimeSeconds || 0
                            : null;
                          return (
                            <td
                              key={`cell-${rowIndex}-${col.id}`}
                              className="px-2.5 py-1.5 text-xs font-semibold text-[#1D2023] tabular-nums border-r border-[#EEF0F4] align-middle font-mts-compact"
                            >
                              {rowReadySec !== null ? formatSecondsToHms(rowReadySec) : ''}
                            </td>
                          );
                        }

                        if (col.id === 'operator') {
                          return (
                            <td
                              key={`cell-${rowIndex}-${col.id}`}
                              className="px-2.5 py-1.5 text-xs font-semibold text-[#1D2023] border-r border-[#EEF0F4] align-middle truncate font-mts-compact"
                            >
                              {row ? (
                                <span className="truncate font-bold text-[#1D2023] block">
                                  {row.operatorName || urmConfig.operatorName || 'Вы'}
                                </span>
                              ) : null}
                            </td>
                          );
                        }

                        if (col.id === 'phone') {
                          const displayPhone = row ? getDisplayPhoneForViewer(row) : '';
                          return (
                            <td
                              key={`cell-${rowIndex}-${col.id}`}
                              className="px-2.5 py-1.5 text-xs font-semibold text-[#1D2023] border-r border-[#EEF0F4] align-middle font-mts-compact"
                            >
                              {row ? (
                                <div className="inline-flex items-center gap-1 min-w-0">
                                  <button
                                    type="button"
                                    onClick={() => handleCopyPhone(row)}
                                    title="Нажмите на номер, чтобы скопировать"
                                    className={`inline-flex items-center gap-1 text-left text-xs font-semibold transition-colors cursor-pointer font-mts-compact tabular-nums ${
                                      copiedPhoneId === row.id
                                        ? 'text-[#109E59]'
                                        : 'text-[#1D2023] hover:text-[#0077FF]'
                                    }`}
                                  >
                                    <span>{displayPhone}</span>
                                    {copiedPhoneId === row.id && (
                                      <Check className="w-3.5 h-3.5 text-[#109E59] shrink-0" />
                                    )}
                                  </button>
                                  {row.shareDirection === 'sent' && (
                                    <span
                                      title="Контакт был отправлен коллеге"
                                      className="inline-flex items-center justify-center w-4 h-4 rounded-md bg-[#F4F5F7] text-[#626C77] shrink-0"
                                    >
                                      <ArrowUpRight className="w-3 h-3 stroke-[2]" />
                                    </span>
                                  )}
                                  {row.shareDirection === 'received' && (
                                    <span
                                      title={
                                        row.sharedPeerName
                                          ? `Контакт получен от коллеги (${row.sharedPeerName})`
                                          : 'Контакт получен от коллеги'
                                      }
                                      className="inline-flex items-center justify-center w-4 h-4 rounded-md bg-[#F4F5F7] text-[#626C77] shrink-0"
                                    >
                                      <ArrowDownLeft className="w-3 h-3 stroke-[2]" />
                                    </span>
                                  )}
                                </div>
                              ) : null}
                            </td>
                          );
                        }

                        if (col.id === 'deleted') {
                          const isDeletedRow = Boolean(
                            row && (row.deletedByOperator || row.type === 'Удален')
                          );
                          return (
                            <td
                              key={`cell-${rowIndex}-${col.id}`}
                              className="px-1 py-1.5 text-center border-r border-[#EEF0F4] align-middle font-mts-compact"
                            >
                              {isDeletedRow ? (
                                <span
                                  title="Номер был удален сотрудником из списка номеров"
                                  className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-rose-50 text-[#FF0023]"
                                >
                                  <Trash2 className="w-3.5 h-3.5 stroke-[2]" />
                                </span>
                              ) : null}
                            </td>
                          );
                        }

                        if (col.id === 'type') {
                          const rowTypeStr = row ? String(row.type) : '';
                          const displayTypeLabel =
                            rowTypeStr === 'По просьбе' ? 'По времени' : rowTypeStr;

                          let pillStyles =
                            'bg-[#F2F3F7] text-[#1D2023] border border-[#DDE1E6]';
                          if (displayTypeLabel === 'MNP') {
                            pillStyles =
                              'bg-emerald-50 text-emerald-700 border border-emerald-200';
                          } else if (displayTypeLabel === 'По времени') {
                            pillStyles =
                              'bg-blue-50 text-[#0077FF] border border-blue-200';
                          } else if (displayTypeLabel === 'АВТО') {
                            pillStyles =
                              'bg-[#F2F3F7] text-[#1D2023] border border-[#DDE1E6]';
                          } else if (
                            displayTypeLabel === 'Недозвон (По времени)' ||
                            displayTypeLabel === 'Недозвон (Авто)'
                          ) {
                            pillStyles =
                              'bg-amber-50 text-amber-700 border border-amber-200';
                          } else if (displayTypeLabel === 'Отказ' || displayTypeLabel === 'Удален') {
                            pillStyles =
                              'bg-[#F2F3F7] text-[#656F7D] border border-[#DDE1E6]';
                          }

                          return (
                            <td
                              key={`cell-${rowIndex}-${col.id}`}
                              className="px-2.5 py-1.5 text-xs text-[#1D2023] border-r border-[#EEF0F4] align-middle font-mts-compact"
                            >
                              {row ? (
                                <div className="inline-flex items-center gap-1 flex-wrap">
                                  <span
                                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap ${pillStyles}`}
                                  >
                                    {displayTypeLabel}
                                  </span>
                                  {row.shareDirection === 'sent' && row.sharePendingColleague && (
                                    <span
                                      title="Ожидает отработки коллегой"
                                      className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#F4F5F7] text-[#626C77] whitespace-nowrap"
                                    >
                                      У коллеги
                                    </span>
                                  )}
                                </div>
                              ) : null}
                            </td>
                          );
                        }

                        if (col.id === 'attempts') {
                          const attemptsVal = row
                            ? row.attemptCount !== undefined
                              ? row.attemptCount
                              : row.type === 'Недозвон (По времени)' || row.type === 'Недозвон (Авто)'
                              ? 3
                              : row.type === 'MNP'
                              ? 0
                              : 1
                            : null;
                          return (
                            <td
                              key={`cell-${rowIndex}-${col.id}`}
                              className="px-2 py-1.5 text-xs font-semibold text-[#1D2023] text-center tabular-nums border-r border-[#EEF0F4] align-middle font-mts-compact"
                            >
                              {attemptsVal !== null ? attemptsVal : ''}
                            </td>
                          );
                        }

                        if (col.id === 'link') {
                          const displayLink = row ? getDisplayLinkForViewer(row) : '';
                          return (
                            <td
                              key={`cell-${rowIndex}-${col.id}`}
                              className="px-2.5 py-1.5 text-xs font-normal text-[#1D2023] border-r border-[#EEF0F4] align-middle font-mts-compact"
                            >
                              {row && displayLink ? (
                                <button
                                  type="button"
                                  onClick={() => handleCopyLink(row)}
                                  title={`Нажмите на ссылку, чтобы скопировать: ${displayLink}`}
                                  className={`w-full text-left truncate text-xs transition-colors cursor-pointer flex items-center gap-1 min-w-0 font-mts-compact ${
                                    copiedRowId === row.id
                                      ? 'text-[#109E59] font-semibold'
                                      : 'text-[#656F7D] hover:text-[#0077FF] font-normal'
                                  }`}
                                >
                                  <span className="truncate">{displayLink}</span>
                                  {copiedRowId === row.id && (
                                    <Check className="w-3.5 h-3.5 text-[#109E59] shrink-0" />
                                  )}
                                </button>
                              ) : null}
                            </td>
                          );
                        }

                        if (col.id === 'city') {
                          return (
                            <td
                              key={`cell-${rowIndex}-${col.id}`}
                              className="px-2.5 py-1.5 text-xs font-normal text-[#1D2023] border-r border-[#EEF0F4] align-middle truncate font-mts-compact"
                            >
                              {row ? row.city : ''}
                            </td>
                          );
                        }

                        if (col.id === 'note') {
                          return (
                            <td
                              key={`cell-${rowIndex}-${col.id}`}
                              className="px-2.5 py-1.5 text-xs font-normal text-[#1D2023] border-r border-[#EEF0F4] last:border-r-0 align-middle font-mts-compact"
                            >
                              {row ? (
                                <div className="flex items-center justify-between gap-2 min-w-0">
                                  <span className="truncate text-xs font-normal text-[#1D2023]" title={row.notes}>
                                    {row.notes}
                                  </span>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {row.shareDirection === 'sent' &&
                                      row.sharePendingColleague &&
                                      onReturnSharedLeadToQueue && (
                                        <button
                                          type="button"
                                          onClick={() => onReturnSharedLeadToQueue(row)}
                                          title="Вернуть неотработанный коллегой номер обратно в свою очередь"
                                          className="h-6 px-2.5 rounded-lg bg-[#F2F3F7] hover:bg-[#E5E7EB] text-[#1D2023] text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                                        >
                                          <RotateCcw className="w-3 h-3 text-[#626C77] shrink-0" />
                                          <span>Вернуть в очередь</span>
                                        </button>
                                      )}
                                    {effectiveIsSupervisor && (
                                      <button
                                        type="button"
                                        onClick={() => setPendingDeleteRow(row)}
                                        title="Удалить запись"
                                        aria-label="Удалить запись"
                                        className="w-6 h-6 rounded-lg text-[#9AA3AF] hover:text-[#E30613] hover:bg-[#F2F3F7] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                      >
                                        <X className="w-3.5 h-3.5 stroke-[1.75]" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              ) : null}
                            </td>
                          );
                        }

                        return (
                          <td
                            key={`cell-${rowIndex}-${col.id}`}
                            className="px-3.5 py-2 text-[12px] font-normal text-[#1D2023] border-r border-[#EEF0F4] last:border-r-0 align-middle font-mts-compact"
                          />
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            )
          ) : (
            /* АНАЛИТИКА МТС: 4 KPI-КАРТОЧКИ + ДИНАМИКА ЗВОНКОВ + КОЛЬЦО СТРУКТУРЫ */
            <div className="flex-1 w-full h-full overflow-y-auto overscroll-contain bg-[#F4F5F7] p-4 sm:p-5 flex flex-col gap-3.5 font-mts-compact">
              {(() => {
                const {
                  periodSaved,
                  periodMnp,
                  periodCallback,
                  periodAuto,
                  periodRefused,
                  periodUnreachableTotal,
                  periodLosses,
                  periodTotalCalls,
                  conversionPct,
                } = chartSummary;

                const groupTargetPct = groupKpiTargets.regular.target;
                const totalAll = Math.max(1, periodTotalCalls);

                const legendLayers: {
                  id: 'mnp' | 'callback' | 'auto' | 'unreachable' | 'refused';
                  metricId: ChartMetricId;
                  label: string;
                  count: number;
                  pct: number;
                  color: string;
                }[] = [
                  {
                    id: 'mnp',
                    metricId: 'mnp',
                    label: 'MNP сразу',
                    count: periodMnp,
                    pct: periodTotalCalls > 0 ? Math.round((periodMnp / totalAll) * 100) : 0,
                    color: '#109E59',
                  },
                  {
                    id: 'callback',
                    metricId: 'callback',
                    label: 'По времени',
                    count: periodCallback,
                    pct: periodTotalCalls > 0 ? Math.round((periodCallback / totalAll) * 100) : 0,
                    color: '#0077FF',
                  },
                  {
                    id: 'auto',
                    metricId: 'auto',
                    label: 'Авто',
                    count: periodAuto,
                    pct: periodTotalCalls > 0 ? Math.round((periodAuto / totalAll) * 100) : 0,
                    color: '#6366F1',
                  },
                  {
                    id: 'unreachable',
                    metricId: 'unreachable',
                    label: 'Недозвон',
                    count: periodUnreachableTotal,
                    pct:
                      periodTotalCalls > 0
                        ? Math.round((periodUnreachableTotal / totalAll) * 100)
                        : 0,
                    color: '#F59E0B',
                  },
                  {
                    id: 'refused',
                    metricId: 'refused',
                    label: 'Отказ',
                    count: periodRefused,
                    pct: periodTotalCalls > 0 ? Math.round((periodRefused / totalAll) * 100) : 0,
                    color: '#E30613',
                  },
                ];

                let runningExactPct = 0;
                const segs = legendLayers.map((s) => {
                  const exactPct = periodTotalCalls > 0 ? (s.count / totalAll) * 100 : 0;
                  const startExactPct = runningExactPct;
                  const midExactPct = startExactPct + exactPct / 2;
                  runningExactPct += exactPct;
                  const midAngleRad = (midExactPct / 100) * 2 * Math.PI - Math.PI / 2;
                  return {
                    ...s,
                    exactPct,
                    startExactPct,
                    midAngleRad,
                  };
                });

                const getSlotVisibleTotal = (d: ChartDataPoint) =>
                  (visibleChartLayers.mnp ? d.mnp : 0) +
                  (visibleChartLayers.callback ? d.callback : 0) +
                  (visibleChartLayers.auto ? d.auto : 0) +
                  (visibleChartLayers.unreachable ? d.unreachable : 0) +
                  (visibleChartLayers.refused ? d.refused : 0);

                const maxVisibleCalls = Math.max(
                  ...chartData.map((d) => getSlotVisibleTotal(d)),
                  4
                );
                const maxAxisValue =
                  maxVisibleCalls <= 4
                    ? 4
                    : Math.ceil((maxVisibleCalls * 1.08) / 4) * 4;
                const guideSteps = [1, 0.75, 0.5, 0.25, 0];

                const donutR = 68;

                const allFiveVisible =
                  visibleChartLayers.mnp &&
                  visibleChartLayers.callback &&
                  visibleChartLayers.auto &&
                  visibleChartLayers.unreachable &&
                  visibleChartLayers.refused;

                const isSingleIsolated = (
                  key: 'mnp' | 'callback' | 'auto' | 'unreachable' | 'refused'
                ) => {
                  const keys: ('mnp' | 'callback' | 'auto' | 'unreachable' | 'refused')[] = [
                    'mnp',
                    'callback',
                    'auto',
                    'unreachable',
                    'refused',
                  ];
                  return keys.every((k) => (k === key ? visibleChartLayers[k] : !visibleChartLayers[k]));
                };

                const toggleIsolateLayer = (
                  key: 'mnp' | 'callback' | 'auto' | 'unreachable' | 'refused',
                  metricId: ChartMetricId
                ) => {
                  if (isSingleIsolated(key)) {
                    setVisibleChartLayers({
                      mnp: true,
                      callback: true,
                      auto: true,
                      unreachable: true,
                      refused: true,
                    });
                    setEqualizerStacked(true);
                  } else {
                    setVisibleChartLayers({
                      mnp: key === 'mnp',
                      callback: key === 'callback',
                      auto: key === 'auto',
                      unreachable: key === 'unreachable',
                      refused: key === 'refused',
                    });
                    setActiveMetric(metricId);
                    setEqualizerStacked(false);
                  }
                };

                return (
                  <>
                    {/* 4 ИТОГОВЫЕ KPI-КАРТОЧКИ НАД ГРАФИКОМ (в стиле KpiDashboard без внешней подложки) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 items-stretch">
                      {/* 1. Всего звонков */}
                      <div className="bg-white rounded-3xl p-5 border border-[#F1F3F5] shadow-mts-card flex flex-col justify-between gap-2.5">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[#626C77]">
                          Всего звонков
                        </span>
                        <div className="text-3xl font-bold text-[#1D2023] tracking-tight font-mts-compact tabular-nums leading-none">
                          {periodTotalCalls}
                        </div>
                        <div className="pt-2 border-t border-[#F1F3F5] text-xs text-[#8C95A0] truncate">
                          За выбранный период
                        </div>
                      </div>

                      {/* 2. Сохранено */}
                      <div className="bg-white rounded-3xl p-5 border border-[#F1F3F5] shadow-mts-card flex flex-col justify-between gap-2.5">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[#626C77]">
                          Сохранено
                        </span>
                        <div className="text-3xl font-bold text-[#1D2023] tracking-tight font-mts-compact tabular-nums leading-none">
                          {periodSaved}
                        </div>
                        <div className="pt-2 border-t border-[#F1F3F5] text-xs text-[#8C95A0] truncate">
                          Удержано клиентов
                        </div>
                      </div>

                      {/* 3. Конверсия */}
                      <div className="bg-white rounded-3xl p-5 border border-[#F1F3F5] shadow-mts-card flex flex-col justify-between gap-2.5">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[#626C77]">
                          Конверсия
                        </span>
                        <div className="text-3xl font-bold text-[#1D2023] tracking-tight font-mts-compact tabular-nums leading-none">
                          {conversionPct}%
                        </div>
                        <div className="pt-2 border-t border-[#F1F3F5] text-xs text-[#8C95A0] tabular-nums truncate">
                          Цель: {groupTargetPct}%
                        </div>
                      </div>

                      {/* 4. Не сохранено */}
                      <div className="bg-white rounded-3xl p-5 border border-[#F1F3F5] shadow-mts-card flex flex-col justify-between gap-2.5">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[#626C77]">
                          Не сохранено
                        </span>
                        <div className="text-3xl font-bold text-[#1D2023] tracking-tight font-mts-compact tabular-nums leading-none">
                          {periodLosses}
                        </div>
                        <div className="pt-2 border-t border-[#F1F3F5] text-xs text-[#8C95A0] tabular-nums truncate">
                          Отказ: {periodRefused} · Недозвон: {periodUnreachableTotal}
                        </div>
                      </div>
                    </div>

                    {/* ОСНОВНОЙ ДАШБОРД: ДИНАМИКА ЗВОНКОВ СЛЕВА + ИТОГИ ПО КАТЕГОРИЯМ СПРАВА */}
                    <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-3.5 min-h-[380px]">
                      {/* ЛЕВАЯ КАРТОЧКА (8 колонок): Динамика звонков */}
                      <div
                        className={`lg:col-span-8 relative ${
                          hoveredBarSlotIdx !== null ? 'z-30' : 'z-20'
                        } bg-white rounded-3xl border border-[#EBECEF] shadow-mts-card p-5 flex flex-col justify-between gap-3`}
                      >
                        {/* Шапка карточки: Заголовок + Индикатор среза + Период */}
                        <div className="flex flex-wrap items-center justify-between gap-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-bold text-[#1D2023] font-mts-extended">
                              Динамика звонков
                            </h3>
                            {!allFiveVisible && (
                              <button
                                type="button"
                                onClick={() => {
                                  setVisibleChartLayers({
                                    mnp: true,
                                    callback: true,
                                    auto: true,
                                    unreachable: true,
                                    refused: true,
                                  });
                                  setEqualizerStacked(true);
                                }}
                                className="px-2.5 py-0.5 rounded-lg bg-[#F4F5F7] hover:bg-[#EAECEF] text-[11px] font-semibold text-[#1D2023] transition-colors cursor-pointer"
                              >
                                Показать все
                              </button>
                            )}
                          </div>

                          {/* Капсула выбора периода: День / Неделя / Месяц / Год (синхронизирована с фильтрами) */}
                          <div className="inline-flex items-center bg-[#F2F3F7] p-1 rounded-full border border-[#E4E7EC] ml-auto">
                            {(
                              [
                                { id: 'day', label: 'День' },
                                { id: 'week', label: 'Неделя' },
                                { id: 'month', label: 'Месяц' },
                                { id: 'year', label: 'Год' },
                              ] as const
                            ).map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => {
                                  if (p.id === 'day') {
                                    if (activePreset !== 'today' && activePreset !== 'yesterday') {
                                      handleSelectPreset('today');
                                    } else {
                                      setChartPeriod('day');
                                    }
                                  } else if (p.id === 'week') {
                                    handleSelectPreset('week');
                                  } else if (p.id === 'month') {
                                    handleSelectPreset('month');
                                  } else {
                                    const nowDay = startOfDay(new Date());
                                    setActivePreset('custom');
                                    setStartDate(new Date(nowDay.getFullYear(), 0, 1));
                                    setEndDate(nowDay);
                                    setChartPeriod('year');
                                  }
                                  setHoveredPointIdx(null);
                                  setHoveredBarSlotIdx(null);
                                }}
                                className={`h-7 px-3 rounded-full text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                                  chartPeriod === p.id
                                    ? 'bg-[#1D2023] text-white shadow-2xs'
                                    : 'text-[#626C77] hover:text-[#1D2023]'
                                }`}
                              >
                                {p.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Постоянная интерактивная легенда под заголовком «Динамика звонков» */}
                        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                          {legendLayers.map((layer) => {
                            const isLayerActive = visibleChartLayers[layer.id];
                            return (
                              <button
                                key={layer.id}
                                type="button"
                                onMouseEnter={() => setHoveredChartCategory(layer.id)}
                                onMouseLeave={() => setHoveredChartCategory(null)}
                                onClick={() => {
                                  setVisibleChartLayers((prev) => ({
                                    ...prev,
                                    [layer.id]: !prev[layer.id],
                                  }));
                                  setEqualizerStacked(true);
                                }}
                                className={`inline-flex items-center gap-2 text-[13px] font-medium cursor-pointer select-none transition-opacity ${
                                  isLayerActive
                                    ? 'text-[#1D2023] opacity-100 hover:opacity-80'
                                    : 'text-[#969FA8] opacity-40 hover:opacity-65 line-through'
                                }`}
                              >
                                <span
                                  className="w-2.5 h-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: layer.color }}
                                />
                                <span>{layer.label}</span>
                              </button>
                            );
                          })}
                        </div>

                        {/* Рабочая область с вертикальными капсулами и шкалой */}
                        <div className="relative flex-1 flex items-stretch pt-3 pb-6 min-h-[308px]">
                          {/* Левая ось значений, строго привязанная к линиям сетки */}
                          <div className="w-8 relative mt-8 mb-7 pr-2 select-none shrink-0">
                            {guideSteps.map((st) => (
                              <span
                                key={`axis-val-${st}`}
                                style={{ top: `${(1 - st) * 100}%` }}
                                className="absolute right-2 -translate-y-1/2 text-[11px] font-medium text-[#8C95A0] tabular-nums leading-none"
                              >
                                {Math.round(st * maxAxisValue)}
                              </span>
                            ))}
                          </div>

                          <div className="relative flex-1 flex flex-col">
                            {/* Горизонтальные направляющие линии сетки */}
                            <div className="absolute inset-x-0 top-8 bottom-7 pointer-events-none">
                              {guideSteps.map((st) => (
                                <div
                                  key={`guide-line-${st}`}
                                  style={{ top: `${(1 - st) * 100}%` }}
                                  className={`absolute inset-x-0 border-t ${
                                    st === 0
                                      ? 'border-[#D5D8DD]'
                                      : 'border-dashed border-[#EEF0F4]'
                                  }`}
                                />
                              ))}
                            </div>

                            {/* Сетка столбцов по интервалам */}
                            <div
                              className="relative z-10 flex-1 grid gap-1.5 sm:gap-2.5 items-stretch"
                              style={{
                                gridTemplateColumns: `repeat(${chartData.length}, minmax(0, 1fr))`,
                              }}
                            >
                              {chartData.map((d, idx) => {
                                const visibleTotal = getSlotVisibleTotal(d);
                                const isSlotHovered = hoveredBarSlotIdx === idx;
                                const isSel = hoveredPointIdx === idx || isSlotHovered;

                                const barSegments = [
                                  {
                                    key: 'refused' as const,
                                    label: 'Отказ',
                                    count: visibleChartLayers.refused ? d.refused : 0,
                                    rawCount: d.refused,
                                    color: '#E30613',
                                  },
                                  {
                                    key: 'unreachable' as const,
                                    label: 'Недозвон',
                                    count: visibleChartLayers.unreachable ? d.unreachable : 0,
                                    rawCount: d.unreachable,
                                    color: '#F59E0B',
                                  },
                                  {
                                    key: 'auto' as const,
                                    label: 'Авто',
                                    count: visibleChartLayers.auto ? d.auto : 0,
                                    rawCount: d.auto,
                                    color: '#6366F1',
                                  },
                                  {
                                    key: 'callback' as const,
                                    label: 'По времени',
                                    count: visibleChartLayers.callback ? d.callback : 0,
                                    rawCount: d.callback,
                                    color: '#0077FF',
                                  },
                                  {
                                    key: 'mnp' as const,
                                    label: 'MNP сразу',
                                    count: visibleChartLayers.mnp ? d.mnp : 0,
                                    rawCount: d.mnp,
                                    color: '#109E59',
                                  },
                                ];
                                const visibleSegments = barSegments.filter((seg) => seg.count > 0);
                                const showTooltipOnLeft = idx >= Math.floor(chartData.length / 2);
                                const isConvGreen =
                                  d.totalCalls > 0 && d.conversion >= groupTargetPct;
                                const slotDenominator = Math.max(1, d.totalCalls);

                                return (
                                  <div
                                    key={`bar-slot-${d.label}-${idx}`}
                                    onMouseEnter={() => {
                                      setHoveredPointIdx(idx);
                                      setHoveredBarSlotIdx(idx);
                                    }}
                                    onMouseLeave={() => {
                                      setHoveredBarSlotIdx(null);
                                      setHoveredBarCapsuleKey(null);
                                    }}
                                    onClick={() => setHoveredPointIdx(idx)}
                                    className={`h-full flex flex-col items-center cursor-pointer group relative ${
                                      isSlotHovered ? 'z-50' : isSel ? 'z-20' : 'z-10'
                                    }`}
                                  >
                                    {/* Надпись над столбцом: всего звонков и % конверсии с верхним отступом */}
                                    <div className="h-8 shrink-0 pb-1 flex items-center justify-center px-0.5">
                                      {d.totalCalls > 0 ? (
                                        <span className="inline-flex items-center gap-0.5 text-[10px] sm:text-[11px] font-bold tabular-nums whitespace-nowrap leading-none">
                                          <span className="text-[#1D2023]">{d.totalCalls} зв.</span>
                                          <span className="text-[#8C95A0]">·</span>
                                          <span
                                            className={
                                              isConvGreen ? 'text-[#109E59]' : 'text-[#626C77]'
                                            }
                                          >
                                            {d.conversion}%
                                          </span>
                                        </span>
                                      ) : (
                                        <span className="text-[11px] font-medium text-[#B0B7C0] tabular-nums">
                                          0
                                        </span>
                                      )}
                                    </div>

                                    {/* Капсульный трек столбца: строго от линии 0 до максимума шкалы */}
                                    <div className="flex-1 min-h-[212px] w-full flex items-end justify-center relative">
                                      <div
                                        className={`w-full max-w-[38px] sm:max-w-[42px] h-full bg-[#F4F5F7] rounded-full flex flex-col justify-end gap-[3px] overflow-hidden transition-all duration-200 ${
                                          isSlotHovered ? 'ring-2 ring-[#1D2023]/15' : ''
                                        }`}
                                      >
                                        {visibleSegments.map((seg) => {
                                          const segPct = Math.min(
                                            100,
                                            (seg.count / maxAxisValue) * 100
                                          );
                                          const gapSubtractPx =
                                            visibleSegments.length > 1
                                              ? ((visibleSegments.length - 1) * 3 * seg.count) /
                                                Math.max(1, visibleTotal)
                                              : 0;
                                          const capsuleKey = `${idx}-${seg.key}`;
                                          const isCapsuleHovered = hoveredBarCapsuleKey === capsuleKey;
                                          const activeHighlightCategory =
                                            hoveredChartCategory || hoveredDonutSegment?.key || null;

                                          let capsuleOpacityClass = 'opacity-75';
                                          if (activeHighlightCategory) {
                                            capsuleOpacityClass =
                                              activeHighlightCategory === seg.key
                                                ? 'opacity-100'
                                                : 'opacity-40';
                                          } else if (isCapsuleHovered) {
                                            capsuleOpacityClass = 'opacity-100';
                                          } else if (isSlotHovered) {
                                            capsuleOpacityClass = hoveredBarCapsuleKey
                                              ? 'opacity-85'
                                              : 'opacity-100';
                                          }

                                          return (
                                            <div
                                              key={seg.key}
                                              onMouseEnter={() => setHoveredBarCapsuleKey(capsuleKey)}
                                              onMouseLeave={() => setHoveredBarCapsuleKey(null)}
                                              style={{
                                                height: isChartAnimatedIn
                                                  ? `calc(${segPct}% - ${gapSubtractPx.toFixed(2)}px)`
                                                  : '0%',
                                                backgroundColor: seg.color,
                                                transitionProperty: 'height, opacity, transform',
                                                transitionDuration: '420ms, 200ms, 200ms',
                                                transitionTimingFunction:
                                                  'cubic-bezier(0.22, 1, 0.36, 1), ease, ease',
                                                transitionDelay: `${idx * 15}ms, 0ms, 0ms`,
                                              }}
                                              className={`w-full rounded-full overflow-hidden transition-all duration-200 ${capsuleOpacityClass}`}
                                            />
                                          );
                                        })}
                                      </div>

                                      {/* Popover-подсказка при наведении на столбец: для левых справа, для правых слева, без обрезания */}
                                      {isSlotHovered && (
                                        <div
                                          className={`pointer-events-none absolute top-1/2 -translate-y-1/2 z-[120] w-52 bg-white rounded-2xl border border-[#DCE0E8] shadow-xl p-3 text-left animate-in fade-in zoom-in-95 duration-150 ${
                                            showTooltipOnLeft
                                              ? 'right-0 sm:right-full sm:mr-2.5'
                                              : 'left-0 sm:left-full sm:ml-2.5'
                                          }`}
                                        >
                                          <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-[#F1F3F6]">
                                            <div>
                                              <div className="text-xs font-bold text-[#1D2023]">
                                                {d.subLabel || d.label}
                                              </div>
                                              <div className="text-[11px] text-[#626C77] tabular-nums">
                                                Всего: {d.totalCalls}
                                              </div>
                                            </div>
                                            <span
                                              className={`px-2 py-0.5 rounded-lg text-[11px] font-bold tabular-nums ${
                                                isConvGreen
                                                  ? 'bg-emerald-50 text-[#109E59]'
                                                  : 'bg-[#F4F5F7] text-[#1D2023]'
                                              }`}
                                            >
                                              {d.conversion}%
                                            </span>
                                          </div>
                                          <div className="space-y-1.5">
                                            {[
                                              { label: 'MNP сразу', count: d.mnp, color: '#109E59' },
                                              {
                                                label: 'По времени',
                                                count: d.callback,
                                                color: '#0077FF',
                                              },
                                              { label: 'Авто', count: d.auto, color: '#6366F1' },
                                              {
                                                label: 'Недозвон',
                                                count: d.unreachable,
                                                color: '#F59E0B',
                                              },
                                              { label: 'Отказ', count: d.refused, color: '#E30613' },
                                            ].map((row) => {
                                              const rowPct =
                                                d.totalCalls > 0
                                                  ? Math.round((row.count / slotDenominator) * 100)
                                                  : 0;
                                              return (
                                                <div
                                                  key={row.label}
                                                  className="flex items-center justify-between text-[11px] tabular-nums"
                                                >
                                                  <span className="flex items-center gap-1.5 text-[#1D2023] font-medium">
                                                    <span
                                                      className="w-2 h-2 rounded-full shrink-0"
                                                      style={{ backgroundColor: row.color }}
                                                    />
                                                    {row.label}
                                                  </span>
                                                  <span className="font-bold text-[#1D2023]">
                                                    {row.count}{' '}
                                                    <span className="font-normal text-[#8C95A0]">
                                                      {rowPct}%
                                                    </span>
                                                  </span>
                                                </div>
                                              );
                                            })}
                                          </div>
                                        </div>
                                      )}
                                    </div>

                                    {/* Подпись интервала под столбцом */}
                                    <span
                                      className={`h-7 shrink-0 pt-1.5 flex items-center text-[11px] sm:text-xs tabular-nums transition-colors whitespace-nowrap leading-none ${
                                        isSel
                                          ? 'font-bold text-[#1D2023]'
                                          : 'font-medium text-[#626C77]'
                                      }`}
                                    >
                                      {d.label}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* ПРАВАЯ КАРТОЧКА (4 колонки): Итоги по категориям */}
                      <div
                        className={`lg:col-span-4 relative ${
                          hoveredDonutSegment ? 'z-30' : 'z-10'
                        } bg-white rounded-3xl border border-[#EBECEF] shadow-mts-card p-5 flex flex-col gap-5`}
                      >
                        <div>
                          <h3 className="text-base font-bold text-[#1D2023] font-mts-extended">
                            Итоги по категориям
                          </h3>
                        </div>

                        <div className="flex-1 flex flex-col items-center justify-center gap-6">
                          {/* Кольцевая диаграмма МТС 176×176 */}
                          <div className="relative w-[176px] h-[176px] flex items-center justify-center shrink-0">
                            <svg width={176} height={176} className="-rotate-90 overflow-visible">
                              <defs>
                                <filter id="mts-donut-ring-3d" x="-25%" y="-25%" width="150%" height="150%">
                                  <feDropShadow dx="0" dy="3.5" stdDeviation="4" floodColor="#1D2023" floodOpacity="0.11" />
                                  <feDropShadow dx="0" dy="1" stdDeviation="1.5" floodColor="#1D2023" floodOpacity="0.07" />
                                </filter>
                              </defs>

                              <circle
                                cx={88}
                                cy={88}
                                r={donutR}
                                fill="none"
                                stroke="#F2F3F7"
                                strokeWidth={18}
                                filter="url(#mts-donut-ring-3d)"
                              />

                              <g filter="url(#mts-donut-ring-3d)">
                                {segs.map((s) => {
                                  const isSelected = isSingleIsolated(s.id);
                                  const isHovered = hoveredDonutSegment?.key === s.id;

                                  const innerRadiusFixed = donutR - 9;
                                  const segStrokeWidth = isSelected
                                    ? isHovered
                                      ? 28
                                      : 26
                                    : isHovered
                                    ? 23
                                    : 18;
                                  const segRadius = innerRadiusFixed + segStrokeWidth / 2;

                                  const dashLen = isChartAnimatedIn ? s.exactPct * 10 : 0;
                                  const startDeg = (s.startExactPct / 100) * 360;

                                  return (
                                    <circle
                                      key={`eq-donut-${s.id}`}
                                      cx={88}
                                      cy={88}
                                      r={segRadius}
                                      pathLength={1000}
                                      fill="none"
                                      stroke={s.color}
                                      strokeWidth={segStrokeWidth}
                                      strokeLinecap="butt"
                                      strokeDasharray={`${dashLen} 2000`}
                                      strokeDashoffset={0}
                                      style={{
                                        transform: `rotate(${startDeg}deg)`,
                                        transformOrigin: '88px 88px',
                                        transition:
                                          'r 180ms cubic-bezier(0.22, 1, 0.36, 1), stroke-width 180ms cubic-bezier(0.22, 1, 0.36, 1), stroke-dasharray 460ms cubic-bezier(0.22, 1, 0.36, 1), transform 460ms cubic-bezier(0.22, 1, 0.36, 1)',
                                      }}
                                      className="cursor-pointer"
                                      onMouseEnter={() => {
                                        if (hoveredDonutSegment?.key !== s.id) {
                                          setHoveredDonutSegment({
                                            key: s.id,
                                            label: s.label,
                                            count: s.count,
                                            color: s.color,
                                            angleRad: s.midAngleRad,
                                          });
                                        }
                                      }}
                                      onMouseLeave={() => setHoveredDonutSegment(null)}
                                      onClick={() => toggleIsolateLayer(s.id, s.metricId)}
                                    />
                                  );
                                })}
                              </g>
                            </svg>

                            <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                              <span className="text-[24px] font-black text-[#1D2023] tabular-nums font-mts-extended leading-none">
                                {conversionPct}%
                              </span>
                              <span className="text-[10px] font-bold uppercase tracking-wider text-[#8C95A0] mt-1">
                                конверсия
                              </span>
                              <span className="text-[11px] font-medium text-[#626C77] tabular-nums mt-0.5">
                                {periodSaved} из {periodTotalCalls}
                              </span>
                            </div>

                            {hoveredDonutSegment &&
                              (() => {
                                const activeSeg =
                                  segs.find((sg) => sg.id === hoveredDonutSegment.key) || null;
                                const staticAngleRad = activeSeg
                                  ? activeSeg.midAngleRad
                                  : hoveredDonutSegment.angleRad;
                                const displayCount = activeSeg
                                  ? activeSeg.count
                                  : hoveredDonutSegment.count;
                                const displayLabel = activeSeg
                                  ? activeSeg.label
                                  : hoveredDonutSegment.label;
                                const displayColor = activeSeg
                                  ? activeSeg.color
                                  : hoveredDonutSegment.color;

                                const cosA = Math.cos(staticAngleRad);
                                const sinA = Math.sin(staticAngleRad);
                                const cx = 88;
                                const cy = 88;
                                const isHoveredSelected =
                                  activeSeg !== null && isSingleIsolated(activeSeg.id);
                                const edgeRadius = isHoveredSelected ? 84 : 78;
                                const tipRadius = isHoveredSelected ? 100 : 94;
                                const edgeX = cx + edgeRadius * cosA;
                                const edgeY = cy + edgeRadius * sinA;
                                const tipX = cx + tipRadius * cosA;
                                const tipY = cy + tipRadius * sinA;

                                const txPct =
                                  cosA > 0.35 ? -14 : cosA < -0.35 ? -86 : -50;
                                const tyPct =
                                  sinA < -0.25 ? -104 : sinA > 0.25 ? 6 : -50;

                                return (
                                  <>
                                    <svg
                                      width={176}
                                      height={176}
                                      className="pointer-events-none absolute inset-0 z-30 overflow-visible"
                                    >
                                      <line
                                        x1={edgeX}
                                        y1={edgeY}
                                        x2={tipX}
                                        y2={tipY}
                                        stroke={displayColor}
                                        strokeWidth={2}
                                        strokeLinecap="round"
                                      />
                                      <circle
                                        cx={edgeX}
                                        cy={edgeY}
                                        r={3.5}
                                        fill={displayColor}
                                        stroke="#FFFFFF"
                                        strokeWidth={1.5}
                                      />
                                    </svg>
                                    <div
                                      style={{
                                        left: `${tipX}px`,
                                        top: `${tipY}px`,
                                        transform: `translate(${txPct}%, ${tyPct}%)`,
                                      }}
                                      className="pointer-events-none absolute z-40 bg-white rounded-2xl border border-[#DCE0E8] shadow-xl px-3.5 py-2 flex items-center gap-2 whitespace-nowrap animate-in fade-in duration-150"
                                    >
                                      <span
                                        className="w-3 h-3 rounded-full border-[2.5px] shrink-0"
                                        style={{ borderColor: displayColor }}
                                      />
                                      <span className="text-xs font-semibold text-[#1D2023]">
                                        {displayLabel}
                                      </span>
                                      <span className="text-sm font-black text-[#1D2023] tabular-nums ml-0.5">
                                        {displayCount}
                                      </span>
                                    </div>
                                  </>
                                );
                              })()}
                          </div>

                          {/* Список итогов по категориям */}
                          <div className="w-full space-y-1.5 pt-3 border-t border-[#F1F3F6]">
                          {segs.map((s) => {
                            const isRowActive = isSingleIsolated(s.id);
                            const barWidthPct =
                              isChartAnimatedIn && s.count > 0 ? Math.max(8, s.pct) : 0;
                            return (
                              <button
                                key={s.id}
                                type="button"
                                onMouseEnter={() =>
                                  setHoveredDonutSegment({
                                    key: s.id,
                                    label: s.label,
                                    count: s.count,
                                    color: s.color,
                                    angleRad: s.midAngleRad,
                                  })
                                }
                                onMouseLeave={() => setHoveredDonutSegment(null)}
                                onClick={() => toggleIsolateLayer(s.id, s.metricId)}
                                className={`w-full px-2.5 py-1.5 rounded-xl flex items-center justify-between text-xs transition-colors cursor-pointer ${
                                  isRowActive
                                    ? 'bg-[#F2F3F7] font-bold'
                                    : 'hover:bg-[#F8F9FB]'
                                }`}
                              >
                                <span className="flex items-center gap-2 font-medium text-[#1D2023]">
                                  <span
                                    className="w-3 h-3 rounded-full border-[3px] shrink-0"
                                    style={{ borderColor: s.color }}
                                  />
                                  <span>{s.label}</span>
                                </span>
                                <div className="flex items-center gap-2.5">
                                  <div className="w-16 h-1.5 rounded-full bg-[#F2F3F7] overflow-hidden hidden sm:block">
                                    <div
                                      style={{
                                        width: `${barWidthPct}%`,
                                        backgroundColor: s.color,
                                        transition: 'width 460ms cubic-bezier(0.22, 1, 0.36, 1)',
                                      }}
                                      className="h-full rounded-full"
                                    />
                                  </div>
                                  <span className="font-bold text-[#1D2023] tabular-nums min-w-[58px] text-right">
                                    {s.count}{' '}
                                    <span className="text-[#8C95A0] font-normal">{s.pct}%</span>
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                        </div>
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>
          )}
        </div>

        {/* МОДАЛЬНОЕ ОКНО 1: «Фильтры» */}
        {isFilterModalOpen && (
          <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4 animate-in fade-in duration-150 font-mts-compact">
            <div className="relative w-full max-w-[480px] bg-white rounded-[28px] border border-[#EBECEF] shadow-2xl flex flex-col overflow-hidden">
              {/* Шапка окна «Фильтры» */}
              <div className="px-6 pt-5 pb-4 border-b border-[#F2F3F7] flex items-center justify-between">
                <h2 className="text-xl font-black text-[#1D2023] font-mts-extended">
                  Фильтры
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setIsCalendarOpen(false);
                    setIsFilterModalOpen(false);
                  }}
                  aria-label="Закрыть фильтры"
                  className="w-9 h-9 rounded-full bg-[#F2F3F7] hover:bg-[#E5E7EB] text-[#1D2023] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4 stroke-[1.75]" />
                </button>
              </div>

              {/* Тело окна «Фильтры»: выбор Подгруппы / Сотрудника (в режиме Группа) и выбор периода с календарем */}
              <div className="p-6 space-y-5">
                {effectiveDataScope === 'department' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <span className="block text-xs font-semibold text-[#626C77]">Подгруппа</span>
                      <MtsDropdownSelect
                        value={selectedGroupFilter}
                        ariaLabel="Фильтр по подгруппе"
                        minWidthClass="w-full"
                        options={[
                          { value: 'all', label: 'Все подгруппы' },
                          ...groupHierarchyOptions,
                        ]}
                        onChange={(nextVal) => {
                          setSelectedGroupFilter(nextVal);
                          setSelectedOperatorFilter('all');
                        }}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-xs font-semibold text-[#626C77]">Сотрудник</span>
                      {(() => {
                        const employeeOptionsMap = new Map<string, string>();
                        for (const s of BUILTIN_SAMPLE_EMPLOYEES) {
                          if (
                            selectedGroupFilter === 'all' ||
                            matchesGroupHierarchyFilter(
                              s.operatorId,
                              s.groupLeaderName,
                              selectedGroupFilter,
                              orgAccounts
                            )
                          ) {
                            employeeOptionsMap.set(s.operatorId, s.operatorName);
                          }
                        }
                        for (const pkg of departmentPackages) {
                          if (
                            selectedGroupFilter === 'all' ||
                            matchesGroupHierarchyFilter(
                              pkg.operatorId,
                              pkg.groupLeaderName,
                              selectedGroupFilter,
                              orgAccounts
                            )
                          ) {
                            employeeOptionsMap.set(pkg.operatorId, pkg.operatorName);
                          }
                        }
                        const empOpts = Array.from(employeeOptionsMap.entries()).map(
                          ([value, label]) => ({ value, label })
                        );
                        return (
                          <MtsDropdownSelect
                            value={selectedOperatorFilter}
                            ariaLabel="Фильтр по сотруднику"
                            minWidthClass="w-full"
                            options={[{ value: 'all', label: 'Все сотрудники' }, ...empOpts]}
                            onChange={(nextVal) => setSelectedOperatorFilter(nextVal)}
                          />
                        );
                      })()}
                    </div>
                  </div>
                )}

                {/* Полоса переключений: Сегодня / Вчера / Неделя / Месяц */}
                <div className="bg-[#F2F3F7] p-1.5 rounded-2xl grid grid-cols-4 gap-1">
                  {(
                    [
                      { id: 'today', label: 'Сегодня' },
                      { id: 'yesterday', label: 'Вчера' },
                      { id: 'week', label: 'Неделя' },
                      { id: 'month', label: 'Месяц' },
                    ] as const
                  ).map((tab) => {
                    const isActive = activePreset === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => handleSelectPreset(tab.id)}
                        className={`py-2.5 px-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                          isActive
                            ? 'bg-white text-[#1D2023] shadow-2xs'
                            : 'text-[#626C77] hover:text-[#1D2023]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {/* Кнопка вызова календаря периода */}
                <div>
                  <div className="text-xs font-semibold text-[#626C77] mb-2">
                    Или укажите период вручную
                  </div>
                  <button
                    type="button"
                    onClick={handleOpenCalendar}
                    className="w-full h-12 px-4 rounded-2xl bg-[#F2F3F7] hover:bg-[#EAECEF] transition-colors flex items-center justify-between cursor-pointer"
                  >
                    <span className="text-[13px] font-bold text-[#1D2023] font-mts-compact">
                      {formatDateRu(startDate)}-{formatDateRu(endDate)}
                    </span>
                    <CalendarIcon className="w-[18px] h-[18px] text-[#1D2023] stroke-[1.75]" />
                  </button>
                </div>
              </div>

              {/* Нижние кнопки: ОЧИСТИТЬ и ПРИМЕНИТЬ */}
              <div className="px-6 py-4 border-t border-[#F2F3F7] flex items-center gap-3.5">
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="flex-1 h-12 rounded-full bg-[#F5F6F8] hover:bg-[#EAECEF] text-[#1D2023] text-xs font-bold uppercase tracking-wide transition-colors cursor-pointer"
                >
                  ОЧИСТИТЬ
                </button>
                <button
                  type="button"
                  onClick={() => setIsFilterModalOpen(false)}
                  className="flex-1 h-12 rounded-full bg-[#FF0023] hover:bg-[#E30613] text-white text-xs font-bold uppercase tracking-wide transition-colors shadow-sm cursor-pointer"
                >
                  ПРИМЕНИТЬ
                </button>
              </div>

              {/* ВСПЛЫВАЮЩИЙ КАЛЕНДАРЬ ПОВЕРХ ОКНА ФИЛЬТРОВ */}
              {isCalendarOpen && (
                <div className="fixed inset-0 z-60 bg-black/25 backdrop-blur-[3px] flex items-center justify-center p-4 animate-in fade-in duration-150 font-mts-compact">
                  <div className="w-full max-w-[560px] bg-white rounded-[28px] border border-[#EBECEF] shadow-2xl p-6">
                    {/* Верхняя навигация календаря */}
                    <div className="flex items-center justify-between mb-5 px-1">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => shiftCalendarMonths(-12)}
                          className="w-7 h-7 rounded-lg hover:bg-[#F2F3F7] text-[#626C77] hover:text-[#1D2023] flex items-center justify-center transition-colors cursor-pointer"
                          title="Предыдущий год"
                        >
                          <ChevronsLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => shiftCalendarMonths(-1)}
                          className="w-7 h-7 rounded-lg hover:bg-[#F2F3F7] text-[#1D2023] flex items-center justify-center transition-colors cursor-pointer"
                          title="Предыдущий месяц"
                        >
                          <ChevronLeft className="w-4 h-4 stroke-[1.75]" />
                        </button>
                      </div>

                      <div className="flex items-center gap-4 text-[14px] font-bold text-[#1D2023] font-mts-compact">
                        <span>
                          {MONTH_NAMES_RU[leftMonthIndex]} {leftMonthYear}
                        </span>
                        <span className="text-[#626C77] font-bold">-</span>
                        <span>
                          {MONTH_NAMES_RU[rightMonthIndex]} {rightMonthYear}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => shiftCalendarMonths(1)}
                          className="w-7 h-7 rounded-lg hover:bg-[#F2F3F7] text-[#1D2023] flex items-center justify-center transition-colors cursor-pointer"
                          title="Следующий месяц"
                        >
                          <ChevronRight className="w-4 h-4 stroke-[1.75]" />
                        </button>
                        <button
                          type="button"
                          onClick={() => shiftCalendarMonths(12)}
                          className="w-7 h-7 rounded-lg hover:bg-[#F2F3F7] text-[#626C77] hover:text-[#1D2023] flex items-center justify-center transition-colors cursor-pointer"
                          title="Следующий год"
                        >
                          <ChevronsRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Две сетки месяцев с вертикальным разделителем */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 relative">
                      <div className="sm:pr-4 sm:border-r sm:border-[#F1F3F5]">
                        {renderMonthGrid(leftMonthDays, 'left')}
                      </div>
                      <div className="sm:pl-4">
                        {renderMonthGrid(rightMonthDays, 'right')}
                      </div>
                    </div>

                    {/* Нижний блок календаря: НАЧАЛО / КОНЕЦ + кнопки Отмена / Выбрать этот период */}
                    <div className="mt-5 pt-4 border-t border-[#F1F3F5]">
                      <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide font-mts-compact">
                        <span className="text-[#1D2023]">
                          НАЧАЛО {formatDateRu(tempStartDate)}
                        </span>
                        <span className="text-[#8C95A0]">·</span>
                        <span className="text-[#FF0023]">
                          КОНЕЦ {formatDateRu(tempEndDate)}
                        </span>
                      </div>

                      <div className="mt-3.5 flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => setIsCalendarOpen(false)}
                          className="px-4 py-2.5 rounded-xl bg-[#F2F3F7] hover:bg-[#E5E7EB] text-[#1D2023] text-xs font-bold transition-colors cursor-pointer"
                        >
                          Отмена
                        </button>
                        <button
                          type="button"
                          onClick={handleApplyCalendarPeriod}
                          className="px-5 py-2.5 rounded-xl bg-[#1D2023] hover:bg-[#2F343A] text-white text-xs font-bold transition-colors cursor-pointer"
                        >
                          Выбрать этот период
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* МОДАЛЬНОЕ ОКНО 3: «Настройки столбцов» */}
        {isOptionsModalOpen && (
          <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4 animate-in fade-in duration-150 font-mts-compact">
            <div className="relative w-full max-w-[460px] bg-white rounded-[28px] border border-[#EBECEF] shadow-2xl flex flex-col overflow-hidden max-h-[90vh]">
              {/* Шапка окна настроек столбцов */}
              <div className="px-6 pt-5 pb-4 border-b border-[#F2F3F7] flex items-center justify-between shrink-0">
                <div>
                  <h2 className="text-xl font-black text-[#1D2023] font-mts-extended">
                    Настройки столбцов
                  </h2>
                  <p className="text-xs text-[#626C77] mt-0.5">
                    Отображение и ширина колонок таблицы
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsOptionsModalOpen(false)}
                  aria-label="Закрыть настройки столбцов"
                  className="w-9 h-9 rounded-full bg-[#F2F3F7] hover:bg-[#E5E7EB] text-[#1D2023] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4 stroke-[1.75]" />
                </button>
              </div>

              {/* Тело модального окна: только управление видимыми столбцами и сброс ширины */}
              <div className="p-6 overflow-y-auto space-y-2.5 bg-white font-mts-compact">
                {TABLE_COLUMNS.map((col) => {
                  const isChecked = visibleColumns[col.id];
                  return (
                    <label
                      key={col.id}
                      className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#F8F9FB] hover:bg-[#F2F3F7] cursor-pointer transition-colors"
                    >
                      <span className="text-xs font-bold text-[#1D2023]">{col.label}</span>
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() =>
                          setVisibleColumns((prev) => ({
                            ...prev,
                            [col.id]: !prev[col.id],
                          }))
                        }
                        className="w-4 h-4 accent-[#1D2023] rounded cursor-pointer"
                      />
                    </label>
                  );
                })}
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => setColWidths({ ...DEFAULT_COLUMN_WIDTHS })}
                    className="w-full h-9 rounded-xl bg-[#F2F3F7] hover:bg-[#E5E7EB] text-xs font-bold text-[#1D2023] transition-colors cursor-pointer"
                  >
                    Сбросить ширину всех столбцов по умолчанию
                  </button>
                </div>
              </div>

              {/* Нижняя кнопка закрытия */}
              <div className="px-6 py-4 border-t border-[#F2F3F7] flex items-center shrink-0">
                <button
                  type="button"
                  onClick={() => setIsOptionsModalOpen(false)}
                  className="w-full h-11 rounded-full bg-[#1D2023] hover:bg-[#2F343A] text-white text-xs font-bold uppercase tracking-wide transition-colors cursor-pointer"
                >
                  Готово
                </button>
              </div>
            </div>
          </div>
        )}

        {/* МОДАЛЬНОЕ ОКНО 4: Подтверждение удаления записи руководителем (РГ / ВС) */}
        {pendingDeleteRow && effectiveIsSupervisor && (() => {
          const recIso = recordDateToMoscowIso(pendingDeleteRow) || moscowTodayIso;
          const recDateDisplay = pendingDeleteRow.date || formatIsoToRuDate(recIso);
          const moscowTodayDisplay = formatIsoToRuDate(moscowTodayIso);
          const recMonthKey = recIso.slice(0, 7);
          const moscowMonthKey = moscowTodayIso.slice(0, 7);
          const isClosedPastMonth = recMonthKey < moscowMonthKey;
          const closedMonthRu = `${recIso.slice(5, 7)}.${recIso.slice(0, 4)}`;

          return (
            <div className="fixed inset-0 z-[70] bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4 animate-in fade-in duration-150 font-mts-compact">
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="delete-record-confirm-title"
                className="w-full max-w-[440px] bg-white rounded-[28px] border border-[#EBECEF] shadow-2xl p-6 flex flex-col gap-4"
              >
                <div className="flex flex-col items-center text-center">
                  <div className="w-12 h-12 rounded-full bg-[#FFF6E5] text-[#F59E0B] flex items-center justify-center mb-3.5">
                    <AlertTriangle className="w-6 h-6 stroke-[2]" />
                  </div>
                  <h2
                    id="delete-record-confirm-title"
                    className="text-lg font-black text-[#1D2023] font-mts-extended leading-snug"
                  >
                    Удаление записи повлияет на рейтинг показателей
                  </h2>
                  <p className="text-[13px] text-[#626C77] mt-2 leading-relaxed">
                    Удаление строки приведёт к автоматической корректировке всех показателей и конверсии.
                  </p>
                </div>

                <div className="bg-[#F8F9FB] border border-[#EBECEF] rounded-2xl p-3.5 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-[#626C77] font-medium shrink-0">
                      Дата удаляемой записи:
                    </span>
                    <span className="font-bold text-[#1D2023] tabular-nums text-right">
                      {recDateDisplay}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-[#EBECEF] flex flex-col gap-1">
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-[#626C77] font-medium shrink-0">
                        Конечная дата пересчёта:
                      </span>
                      <span className="font-bold text-[#1D2023] tabular-nums text-right">
                        {moscowTodayDisplay}
                      </span>
                    </div>
                    {isClosedPastMonth && (
                      <div className="text-[11px] text-[#626C77] leading-snug">
                        (пересчёт только за закрытый месяц {closedMonthRu}, показатели нового месяца не затрагиваются)
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={isDeletingRow}
                    onClick={() => setPendingDeleteRow(null)}
                    className="flex-1 h-11 rounded-full bg-[#F2F3F7] hover:bg-[#E5E7EB] text-[#1D2023] text-xs font-bold transition-colors cursor-pointer disabled:opacity-60"
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    disabled={isDeletingRow}
                    onClick={handleConfirmDeletePendingRow}
                    className="flex-1 h-11 rounded-full bg-[#E30613] hover:bg-[#C80510] text-white text-xs font-bold transition-colors shadow-sm cursor-pointer disabled:opacity-60"
                  >
                    {isDeletingRow ? 'Удаление...' : 'Удалить запись'}
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
};
