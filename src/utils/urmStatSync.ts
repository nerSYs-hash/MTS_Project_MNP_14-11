import { ShiftHistoryRecord, ShiftStats, UrmUserRole } from '../types';

export type { UrmUserRole };

export interface UrmSyncConfig {
  enabled: boolean;
  operatorId: string;
  operatorName: string;
  groupLeaderName: string;
  vsLogin?: string;
  rgLogin?: string;
  networkFolderPath: string;
  isSupervisorReader: boolean;
}

export function formatPersonFullName(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  return trimmed
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
}

export function normalizeUserRole(
  rawRole?: unknown,
  isSupervisorReader?: boolean
): UrmUserRole {
  const normalized = typeof rawRole === 'string' ? rawRole.trim().toLowerCase() : '';
  if (normalized === 'rg') return 'rg';
  if (normalized === 'vs') return 'vs';
  if (normalized === 'expert' || normalized === 'operator') return 'expert';
  return isSupervisorReader ? 'rg' : 'expert';
}

export function resolveAccountRole(
  acc?: { role?: unknown; isSupervisorReader?: boolean } | null
): UrmUserRole {
  return normalizeUserRole(acc?.role, acc?.isSupervisorReader);
}

export function isSupervisorRole(role: UrmUserRole): boolean {
  return role === 'rg' || role === 'vs';
}

export function normalizeOrgAccountRecord<
  T extends {
    login?: string;
    role?: unknown;
    isSupervisorReader?: boolean;
    vsLogin?: string;
    rgLogin?: string;
    groupLeaderName?: string;
  },
>(acc: T): T & { role: UrmUserRole; isSupervisorReader: boolean; vsLogin?: string; rgLogin?: string } {
  const role = resolveAccountRole(acc);
  const selfLower = (acc.login || '').trim().toLowerCase();
  const rawVs = typeof acc.vsLogin === 'string' ? acc.vsLogin.trim() : '';
  const rawRg = typeof acc.rgLogin === 'string' ? acc.rgLogin.trim() : '';
  const vsLogin =
    role === 'expert' && rawVs && rawVs.toLowerCase() !== selfLower ? rawVs : undefined;
  const rgLogin =
    role !== 'rg' && rawRg && rawRg.toLowerCase() !== selfLower ? rawRg : undefined;

  return {
    ...acc,
    role,
    isSupervisorReader: isSupervisorRole(role),
    vsLogin,
    rgLogin,
  };
}

export function getRoleDisplayLabel(role: UrmUserRole): string {
  if (role === 'vs') return 'Ведущий специалист';
  if (role === 'rg') return 'Руководитель Группы';
  return 'Эксперт';
}

export function getRoleShortLabel(role: UrmUserRole): string {
  if (role === 'vs') return 'ВС';
  if (role === 'rg') return 'РГ';
  return 'Эксперт';
}

const GENERIC_OS_USERNAMES = new Set([
  'user',
  'admin',
  'administrator',
  'operator',
  'urm',
  'guest',
  'default',
  'defaultuser0',
]);

export function isGenericOsUsername(username: string): boolean {
  const clean = (username || '').trim().toLowerCase();
  if (!clean) return true;
  return GENERIC_OS_USERNAMES.has(clean);
}

function hashSupervisorAccessCode(raw: string): string {
  const str = `mts_sup_2026::${raw.trim()}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const VALID_SUPERVISOR_CODE_HASHES = new Set(['959d2a1c', 'e9a13c47']);

export function verifySupervisorAccessCode(rawCode: string): boolean {
  const trimmed = (rawCode || '').trim();
  if (!trimmed) return false;
  const envCode = (import.meta.env?.VITE_SUPERVISOR_ACCESS_CODE || '').trim();
  if (envCode && trimmed === envCode) {
    return true;
  }
  return VALID_SUPERVISOR_CODE_HASHES.has(hashSupervisorAccessCode(trimmed));
}

export interface MonthlyArchiveStats {
  monthKey: string; // YYYY-MM
  totalCalls: number;
  savedCount: number;
  mnpCount: number;
  callbackCount: number;
  autoCount: number;
  refusedCount: number;
  unreachableCount: number;
  conversionRate: number;
  updatedAt: number;
}

export interface UrmEmployeeStatPackage {
  version: 1;
  operatorId: string;
  operatorName: string;
  groupLeaderName?: string;
  role?: UrmUserRole;
  updatedAt: number;
  todayDate: string;
  todayStats: {
    totalCalls: number;
    savedCount: number;
    refusedCount: number;
    unreachableCount: number;
    readyTimeSeconds?: number;
  };
  monthlyArchives?: Record<string, MonthlyArchiveStats>;
  records: ShiftHistoryRecord[];
}

export function formatSecondsToHms(totalSeconds: number | undefined | null): string {
  const safeSec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(safeSec / 3600);
  const minutes = Math.floor((safeSec % 3600) / 60);
  const seconds = safeSec % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export interface UrmEmployeeSummary {
  operatorId: string;
  operatorName: string;
  groupLeaderName: string;
  updatedAt: number;
  totalCalls: number;
  savedCount: number;
  mnpCount: number;
  callbackCount: number;
  autoCount: number;
  refusedCount: number;
  unreachableCount: number;
  conversionPct: number;
  recordsCount: number;
}

export interface ConversionThresholdScale {
  tolerance: number;
  target: number;
  aggression: number;
}

export interface EmployeeKpiOverride {
  monthlyPlan: number;
  isTrainee: boolean;
}

export interface GroupKpiTargetsConfig {
  regular: ConversionThresholdScale;
  trainee: ConversionThresholdScale;
  defaultMonthlyPlan: number;
  employees: Record<string, EmployeeKpiOverride>;
}

const STORAGE_URM_SYNC_CONFIG_KEY = 'mts_urm_stat_sync_config_v1';
export const STORAGE_GROUP_KPI_TARGETS_KEY = 'mts_group_kpi_targets_v1';
const STORAGE_MONTHLY_ARCHIVES_KEY = 'mts_retention_monthly_archives_v1';

/**
 * Текущая дата по московскому времени (Europe/Moscow) в формате YYYY-MM-DD
 */
export function getMoscowDateIso(dateInput?: Date | number): string {
  try {
    const dt = dateInput !== undefined ? new Date(dateInput) : new Date();
    return dt.toLocaleDateString('en-CA', { timeZone: 'Europe/Moscow' });
  } catch {
    const dt = dateInput !== undefined ? new Date(dateInput) : new Date();
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
}

export function formatIsoToRuDate(isoDate: string): string {
  const m = String(isoDate || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoDate;
  return `${m[3]}.${m[2]}.${m[1]}`;
}

export function getMoscowTodayRu(): string {
  return formatIsoToRuDate(getMoscowDateIso());
}

export function recordDateToMoscowIso(
  rec: Pick<ShiftHistoryRecord, 'date' | 'timestamp'>
): string | null {
  const rawDate = (rec.date || '').trim();
  const match = rawDate.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (match) {
    const day = match[1].padStart(2, '0');
    const month = match[2].padStart(2, '0');
    const year = match[3];
    return `${year}-${month}-${day}`;
  }
  if (typeof rec.timestamp === 'number' && !Number.isNaN(rec.timestamp) && rec.timestamp > 0) {
    return getMoscowDateIso(rec.timestamp);
  }
  return null;
}

export function isRecordPastMoscowDate(
  rec: Pick<ShiftHistoryRecord, 'date' | 'timestamp'>,
  moscowTodayIso?: string
): boolean {
  const todayIso = moscowTodayIso || getMoscowDateIso();
  const recIso = recordDateToMoscowIso(rec);
  if (!recIso) return false;
  return recIso < todayIso;
}

export function shouldMaskShiftRecord(
  rec: Pick<ShiftHistoryRecord, 'date' | 'timestamp'>,
  isSupervisorReader: boolean,
  moscowTodayIso?: string
): boolean {
  if (isSupervisorReader) return false;
  return isRecordPastMoscowDate(rec, moscowTodayIso);
}

/**
 * Маскирование номера телефона: первые 3 цифры открыты, каждая из оставшихся цифр заменяется на '*'
 */
export function maskPhoneForAntifraud(phone: string): string {
  const raw = String(phone || '');
  if (!raw) return '';
  let digitIdx = 0;
  let masked = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (/\d/.test(ch)) {
      masked += digitIdx < 3 ? ch : '*';
      digitIdx++;
    } else {
      masked += ch;
    }
  }
  return masked;
}

/**
 * Маскирование ссылки: первые 10 символов открыты + ровно три звёздочки '***'
 */
export function maskLinkForAntifraud(link: string): string {
  const raw = String(link || '');
  if (!raw) return '';
  if (raw.length <= 10) return `${raw}***`;
  return `${raw.slice(0, 10)}***`;
}

export function recalculateMonthlyArchivesFromRecords(
  records: ShiftHistoryRecord[]
): Record<string, MonthlyArchiveStats> {
  const map: Record<string, MonthlyArchiveStats> = {};
  const now = Date.now();

  for (const rec of records) {
    if (!rec || rec.deletedByOperator || rec.type === 'Удален' || rec.shareDirection === 'received') {
      continue;
    }
    const iso = recordDateToMoscowIso(rec);
    if (!iso || iso.length < 7) continue;
    const monthKey = iso.slice(0, 7);

    if (!map[monthKey]) {
      map[monthKey] = {
        monthKey,
        totalCalls: 0,
        savedCount: 0,
        mnpCount: 0,
        callbackCount: 0,
        autoCount: 0,
        refusedCount: 0,
        unreachableCount: 0,
        conversionRate: 0,
        updatedAt: now,
      };
    }

    const bucket = map[monthKey];
    if (rec.type === 'MNP') {
      bucket.mnpCount += 1;
      bucket.savedCount += 1;
      bucket.totalCalls += 1;
    } else if (rec.type === 'По времени' || (rec.type as string) === 'По просьбе') {
      bucket.callbackCount += 1;
      bucket.savedCount += 1;
      bucket.totalCalls += 1;
    } else if (rec.type === 'АВТО') {
      bucket.autoCount += 1;
      bucket.savedCount += 1;
      bucket.totalCalls += 1;
    } else if (rec.type === 'Отказ') {
      bucket.refusedCount += 1;
      bucket.totalCalls += 1;
    } else if (rec.type === 'Недозвон (По времени)' || rec.type === 'Недозвон (Авто)') {
      bucket.unreachableCount += 1;
      bucket.totalCalls += 1;
    }
  }

  for (const key of Object.keys(map)) {
    const b = map[key];
    b.conversionRate =
      b.totalCalls > 0 ? Number(((b.savedCount / b.totalCalls) * 100).toFixed(1)) : 0;
  }

  return map;
}

export function loadLocalMonthlyArchives(): Record<string, MonthlyArchiveStats> {
  try {
    const raw = localStorage.getItem(STORAGE_MONTHLY_ARCHIVES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return parsed as Record<string, MonthlyArchiveStats>;
      }
    }
  } catch {
    // ignore
  }
  return {};
}

export function saveLocalMonthlyArchives(archives: Record<string, MonthlyArchiveStats>): void {
  try {
    localStorage.setItem(STORAGE_MONTHLY_ARCHIVES_KEY, JSON.stringify(archives));
  } catch {
    // ignore
  }
}

export interface BuiltinGroupEmployeeInfo {
  operatorId: string;
  operatorName: string;
  groupLeaderName: string;
}

export const BUILTIN_GROUP_EMPLOYEES: BuiltinGroupEmployeeInfo[] = [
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

export const BUILTIN_SAMPLE_EMPLOYEES_OVERRIDES: Record<string, EmployeeKpiOverride> = {
  usmanova: { monthlyPlan: 216, isTrainee: false },
  aliullin: { monthlyPlan: 222, isTrainee: false },
  bespalova: { monthlyPlan: 193, isTrainee: false },
  navlyutova: { monthlyPlan: 400, isTrainee: false },
  polyanskaya: { monthlyPlan: 200, isTrainee: true },
  chadaev: { monthlyPlan: 484, isTrainee: false },
  dankin: { monthlyPlan: 484, isTrainee: false },
  sidorov: { monthlyPlan: 485, isTrainee: false },
  desyatnikova: { monthlyPlan: 220, isTrainee: true },
  klimenko: { monthlyPlan: 421, isTrainee: false },
  arhireev: { monthlyPlan: 391, isTrainee: false },
  dobychina: { monthlyPlan: 244, isTrainee: false },
  polkanov: { monthlyPlan: 489, isTrainee: false },
  bakunov: { monthlyPlan: 488, isTrainee: false },
  sankovskaya: { monthlyPlan: 490, isTrainee: false },
  novotorzhentsev: { monthlyPlan: 236, isTrainee: true },
  vahitova: { monthlyPlan: 359, isTrainee: false },
  antonova: { monthlyPlan: 480, isTrainee: false },
};

export const DEFAULT_GROUP_KPI_TARGETS: GroupKpiTargetsConfig = {
  regular: {
    tolerance: 40,
    target: 44,
    aggression: 52,
  },
  trainee: {
    tolerance: 32,
    target: 40,
    aggression: 46,
  },
  defaultMonthlyPlan: 400,
  employees: { ...BUILTIN_SAMPLE_EMPLOYEES_OVERRIDES },
};

export function loadGroupKpiTargets(): GroupKpiTargetsConfig {
  try {
    const raw = localStorage.getItem(STORAGE_GROUP_KPI_TARGETS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        regular: {
          ...DEFAULT_GROUP_KPI_TARGETS.regular,
          ...(parsed.regular || {}),
        },
        trainee: {
          ...DEFAULT_GROUP_KPI_TARGETS.trainee,
          ...(parsed.trainee || {}),
        },
        defaultMonthlyPlan:
          typeof parsed.defaultMonthlyPlan === 'number' && parsed.defaultMonthlyPlan > 0
            ? parsed.defaultMonthlyPlan
            : DEFAULT_GROUP_KPI_TARGETS.defaultMonthlyPlan,
        employees: {
          ...BUILTIN_SAMPLE_EMPLOYEES_OVERRIDES,
          ...(parsed.employees && typeof parsed.employees === 'object' ? parsed.employees : {}),
        },
      };
    }
  } catch {
    // ignore
  }
  return {
    ...DEFAULT_GROUP_KPI_TARGETS,
    employees: { ...BUILTIN_SAMPLE_EMPLOYEES_OVERRIDES },
  };
}

export function saveGroupKpiTargets(config: GroupKpiTargetsConfig): void {
  try {
    localStorage.setItem(STORAGE_GROUP_KPI_TARGETS_KEY, JSON.stringify(config));
  } catch {
    // ignore
  }
}

const IDB_NAME = 'mts_urm_fs_sync_db_v1';
const IDB_STORE = 'dir_handles';
const IDB_DIR_KEY = 'active_urm_stats_dir';
const CIPHER_PREFIX = 'MTS-URM-STAT-V1::';
const CIPHER_SECRET = 'MTS_MNP_URM_SECRET_2026_ADMSK';

interface ElectronUrmBridge {
  isElectron?: boolean;
  urmGetOsUser?: () => Promise<{ username: string; hostname: string }>;
  urmSetNetworkPath?: (
    folderPath: string
  ) => Promise<{ ok: boolean; folderPath?: string; error?: string }>;
  urmPublishUpdate?: (payload: {
    folderPath?: string;
    base64Data?: string;
    version: string;
    buildTime?: number;
  }) => Promise<{
    ok: boolean;
    targetPath?: string;
    versionJsonPath?: string;
    version?: string;
    sizeBytes?: number;
    error?: string;
  }>;
  urmSyncWrite?: (
    folderPath: string,
    fileName: string,
    content: string
  ) => Promise<{ ok: boolean; filePath?: string; error?: string; timestamp?: number }>;
  urmSyncReadAll?: (
    folderPath: string
  ) => Promise<{
    ok: boolean;
    files: { fileName: string; content: string; mtimeMs: number }[];
    error?: string;
    timestamp?: number;
  }>;
}

function getElectronBridge(): ElectronUrmBridge | null {
  if (typeof window === 'undefined') return null;
  const api = (window as unknown as { electronAPI?: ElectronUrmBridge }).electronAPI;
  return api || null;
}

export function hasNativeUrmIpcBridge(): boolean {
  const api = getElectronBridge();
  return Boolean(api && typeof api.urmSyncWrite === 'function' && typeof api.urmSyncReadAll === 'function');
}

export const DEFAULT_URM_NETWORK_PATH =
  '\\\\msk.mts.ru\\MSK\\User\\Folders\\Homes\\iivanov.ADMSK\\MSK_Stats';
export const DEFAULT_URM_NETWORK_FOLDER_PATH = DEFAULT_URM_NETWORK_PATH;
export const LOCAL_TEST_URM_NETWORK_PATH = 'C:\\MTS_Test_Net';
export const LOCAL_URM_HTTP_BRIDGE_URL = 'http://127.0.0.1:8000';

let lastHttpBridgeProbeAt = 0;
let lastHttpBridgeReachable: boolean | null = null;

export async function checkLocalHttpBridgeAvailable(force = false): Promise<boolean> {
  const now = Date.now();
  if (!force && lastHttpBridgeReachable !== null && now - lastHttpBridgeProbeAt < 10000) {
    return lastHttpBridgeReachable;
  }
  if (typeof fetch !== 'function') {
    lastHttpBridgeReachable = false;
    lastHttpBridgeProbeAt = now;
    return false;
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 700);
  try {
    const res = await fetch(`${LOCAL_URM_HTTP_BRIDGE_URL}/api/health`, {
      method: 'GET',
      signal: controller.signal,
      cache: 'no-store',
    });
    const reachable = Boolean(res && res.status >= 200 && res.status < 500);
    lastHttpBridgeReachable = reachable;
    lastHttpBridgeProbeAt = Date.now();
    return reachable;
  } catch {
    lastHttpBridgeReachable = false;
    lastHttpBridgeProbeAt = Date.now();
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

async function readFilesViaLocalHttpBridge(
  folderPath: string,
  targetFileNames?: string[]
): Promise<{ ok: boolean; files: { fileName: string; content: string }[] }> {
  const reachable = await checkLocalHttpBridgeAvailable();
  if (!reachable) {
    return { ok: false, files: [] };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 1800);
  try {
    const res = await fetch(
      `${LOCAL_URM_HTTP_BRIDGE_URL}/api/urm/read-all?folderPath=${encodeURIComponent(folderPath)}`,
      {
        method: 'GET',
        signal: controller.signal,
        cache: 'no-store',
      }
    );
    if (res.ok) {
      const json = (await res.json()) as {
        ok?: boolean;
        files?: { fileName?: string; name?: string; content?: string }[];
      };
      if (Array.isArray(json?.files)) {
        return {
          ok: true,
          files: json.files
            .filter((f) => typeof f.content === 'string')
            .map((f) => ({
              fileName: String(f.fileName || f.name || ''),
              content: String(f.content || ''),
            })),
        };
      }
    }
  } catch {
    // fallback to direct static file reads
  } finally {
    window.clearTimeout(timer);
  }

  if (targetFileNames && targetFileNames.length > 0) {
    const collected: { fileName: string; content: string }[] = [];
    for (const fileName of targetFileNames) {
      const fileCtrl = new AbortController();
      const fileTimer = window.setTimeout(() => fileCtrl.abort(), 1200);
      try {
        const fRes = await fetch(`${LOCAL_URM_HTTP_BRIDGE_URL}/${encodeURIComponent(fileName)}`, {
          method: 'GET',
          signal: fileCtrl.signal,
          cache: 'no-store',
        });
        if (fRes.ok) {
          const text = await fRes.text();
          if (text) {
            collected.push({ fileName, content: text });
          }
        }
      } catch {
        // ignore missing file
      } finally {
        window.clearTimeout(fileTimer);
      }
    }
    return { ok: collected.length > 0, files: collected };
  }

  return { ok: false, files: [] };
}

async function writeFileViaLocalHttpBridge(
  folderPath: string,
  fileName: string,
  content: string
): Promise<boolean> {
  const reachable = await checkLocalHttpBridgeAvailable();
  if (!reachable) return false;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 1800);
  try {
    const res = await fetch(`${LOCAL_URM_HTTP_BRIDGE_URL}/api/urm/write`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folderPath, fileName, content }),
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

async function readAllViaElectronWithFallback(folderPath: string): Promise<{
  ok: boolean;
  files: { fileName: string; content: string; mtimeMs: number }[];
  error?: string;
}> {
  const api = getElectronBridge();
  if (!api?.urmSyncReadAll) {
    return { ok: false, files: [], error: 'IPC мост недоступен' };
  }
  const primary = await api.urmSyncReadAll(folderPath);
  if (primary.ok) {
    return primary;
  }
  if (folderPath === DEFAULT_URM_NETWORK_PATH) {
    const localTestRes = await api.urmSyncReadAll(LOCAL_TEST_URM_NETWORK_PATH);
    if (localTestRes.ok) {
      return localTestRes;
    }
  }
  return primary;
}

export function loadUrmSyncConfig(): UrmSyncConfig {
  const defaultConfig: UrmSyncConfig = {
    enabled: false,
    operatorId: '',
    operatorName: '',
    groupLeaderName: '',
    networkFolderPath: DEFAULT_URM_NETWORK_PATH,
    isSupervisorReader: false,
  };
  try {
    const raw = localStorage.getItem(STORAGE_URM_SYNC_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ...defaultConfig,
        ...parsed,
        networkFolderPath:
          typeof parsed.networkFolderPath === 'string' && parsed.networkFolderPath.trim()
            ? parsed.networkFolderPath
            : defaultConfig.networkFolderPath,
      };
    }
  } catch {
    // ignore
  }
  return defaultConfig;
}

export function saveUrmSyncConfig(config: UrmSyncConfig): void {
  try {
    localStorage.setItem(STORAGE_URM_SYNC_CONFIG_KEY, JSON.stringify(config));
    if (config.operatorId) {
      const key = `mts_user_personal_prefs_v1_${config.operatorId.trim().toLowerCase()}`;
      const existing = JSON.parse(localStorage.getItem(key) || '{}');
      existing[STORAGE_URM_SYNC_CONFIG_KEY] = JSON.stringify(config);
      localStorage.setItem(key, JSON.stringify(existing));
    }
    if (config.networkFolderPath && config.networkFolderPath.trim()) {
      const api = getElectronBridge();
      if (api && typeof api.urmSetNetworkPath === 'function') {
        api.urmSetNetworkPath(config.networkFolderPath.trim()).catch(() => {});
      }
    }
    window.dispatchEvent(new CustomEvent('mts-urm-sync-config-changed', { detail: config }));
  } catch {
    // ignore
  }
}

export async function detectOsUsername(): Promise<string> {
  try {
    const api = getElectronBridge();
    if (api && typeof api.urmGetOsUser === 'function') {
      const info = await api.urmGetOsUser();
      const raw = (info?.username || '').trim();
      if (raw && !isGenericOsUsername(raw)) {
        return raw;
      }
    }
  } catch {
    // ignore
  }
  return '';
}

/**
 * Шифрование пакета статистики сотрудника (.mtsstat),
 * чтобы коллеги в общей папке не могли прочитать чужие файлы через Блокнот
 */
export function encryptStatPackage(pkg: UrmEmployeeStatPackage): string {
  const json = JSON.stringify(pkg);
  const utf8Bytes = new TextEncoder().encode(json);
  const keyBytes = new TextEncoder().encode(CIPHER_SECRET);
  const out = new Uint8Array(utf8Bytes.length);
  for (let i = 0; i < utf8Bytes.length; i++) {
    out[i] = utf8Bytes[i] ^ keyBytes[i % keyBytes.length] ^ ((i * 31) & 0xff);
  }
  let binary = '';
  for (let i = 0; i < out.length; i++) {
    binary += String.fromCharCode(out[i]);
  }
  return `${CIPHER_PREFIX}${btoa(binary)}`;
}

export function decryptStatPackage(rawText: string): UrmEmployeeStatPackage | null {
  try {
    const trimmed = rawText.trim();
    if (trimmed.startsWith(CIPHER_PREFIX)) {
      const b64 = trimmed.slice(CIPHER_PREFIX.length);
      const binary = atob(b64);
      const bytes = new Uint8Array(binary.length);
      const keyBytes = new TextEncoder().encode(CIPHER_SECRET);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i) ^ keyBytes[i % keyBytes.length] ^ ((i * 31) & 0xff);
      }
      const jsonStr = new TextDecoder().decode(bytes);
      const parsed = JSON.parse(jsonStr);
      if (parsed && Array.isArray(parsed.records)) {
        if ('role' in parsed) {
          parsed.role = normalizeUserRole(parsed.role, false);
        }
        return parsed as UrmEmployeeStatPackage;
      }
    } else if (trimmed.startsWith('{')) {
      const parsed = JSON.parse(trimmed);
      if (parsed && Array.isArray(parsed.records)) {
        if ('role' in parsed) {
          parsed.role = normalizeUserRole(parsed.role, false);
        }
        return parsed as UrmEmployeeStatPackage;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

// ======================== IndexedDB для хранения доступа к сетевой папке (работает даже через чистый update.asar!) ========================

function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveDirectoryHandleToIdb(handle: FileSystemDirectoryHandle): Promise<void> {
  const db = await openHandleDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(handle, IDB_DIR_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function getDirectoryHandleFromIdb(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await openHandleDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_DIR_KEY);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as FileSystemDirectoryHandle) || null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    });
  } catch {
    return null;
  }
}

export async function clearDirectoryHandleFromIdb(): Promise<void> {
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(IDB_DIR_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // ignore
  }
}

/**
 * Выбор и подключение сетевой папки через стандартное окно Windows (работает в update.asar без пересборки .exe!)
 * Предварительно копирует введенный сетевой путь в буфер обмена, чтобы можно было просто вставить его (Ctrl+V).
 */
export async function pickAndConnectUrmFolder(
  suggestedNetworkPath?: string
): Promise<{ ok: boolean; folderName?: string; error?: string }> {
  try {
    if (suggestedNetworkPath && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(suggestedNetworkPath.trim());
      } catch {
        // ignore
      }
    }

    const win = window as unknown as {
      showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
    };

    if (typeof win.showDirectoryPicker !== 'function') {
      return {
        ok: false,
        error: 'Выбор папки через проводник недоступен в текущем окружении. Используйте прямой путь.',
      };
    }

    const dirHandle = await win.showDirectoryPicker({ mode: 'readwrite' });
    await saveDirectoryHandleToIdb(dirHandle);
    return { ok: true, folderName: dirHandle.name };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('abort')) {
      return { ok: false, error: 'Выбор папки отменён' };
    }
    return { ok: false, error: msg };
  }
}

async function ensureDirPermission(
  handle: FileSystemDirectoryHandle,
  mode: 'read' | 'readwrite'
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
    if (typeof h.requestPermission === 'function') {
      const status = await h.requestPermission({ mode });
      return status === 'granted';
    }
    return true;
  } catch {
    return false;
  }
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export async function publishUpdatePackageToNetworkFolder(params: {
  buffer?: ArrayBuffer | null;
  version: string;
  buildTime?: number;
  folderPath?: string;
}): Promise<{
  ok: boolean;
  targetPath?: string;
  version?: string;
  sizeBytes?: number;
  error?: string;
}> {
  const cfg = loadUrmSyncConfig();
  const effectiveFolderPath = (
    params.folderPath ||
    cfg.networkFolderPath ||
    DEFAULT_URM_NETWORK_PATH
  ).trim();
  const effectiveBuildTime = params.buildTime || Date.now();
  const api = getElectronBridge();

  if (api && typeof api.urmPublishUpdate === 'function') {
    const base64Data =
      params.buffer && params.buffer.byteLength > 0
        ? arrayBufferToBase64(params.buffer)
        : undefined;
    const res = await api.urmPublishUpdate({
      folderPath: effectiveFolderPath,
      base64Data,
      version: params.version,
      buildTime: effectiveBuildTime,
    });
    if (res.ok) {
      return {
        ok: true,
        targetPath: res.targetPath,
        version: res.version || params.version,
        sizeBytes: res.sizeBytes,
      };
    }
    return {
      ok: false,
      error: res.error || 'Не удалось выложить update.asar в сетевую папку',
    };
  }

  const dirHandle = await getDirectoryHandleFromIdb();
  if (dirHandle) {
    const granted = await ensureDirPermission(dirHandle, 'readwrite');
    if (!granted) {
      return {
        ok: false,
        error: 'Нет прав на запись в выбранную сетевую папку. Подключите её заново в Профиле.',
      };
    }
    if (!params.buffer || params.buffer.byteLength < 64 * 1024) {
      return {
        ok: false,
        error: 'Не удалось загрузить корректный пакет update.asar для записи в сетевую папку.',
      };
    }
    try {
      const updatesDir = await dirHandle.getDirectoryHandle('updates', { create: true });

      const asarHandle = await updatesDir.getFileHandle('update.asar', { create: true });
      const asarWritable = await asarHandle.createWritable();
      await asarWritable.write(params.buffer);
      await asarWritable.close();

      const versionPayload = JSON.stringify(
        {
          version: params.version,
          buildTime: effectiveBuildTime,
          publishedAt: new Date(effectiveBuildTime).toISOString(),
          fileName: 'update.asar',
          sizeBytes: params.buffer.byteLength,
        },
        null,
        2
      );
      const verHandle = await updatesDir.getFileHandle('version.json', { create: true });
      const verWritable = await verHandle.createWritable();
      await verWritable.write(versionPayload);
      await verWritable.close();

      return {
        ok: true,
        targetPath: `${dirHandle.name}\\updates\\update.asar`,
        version: params.version,
        sizeBytes: params.buffer.byteLength,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Ошибка записи update.asar в папку',
      };
    }
  }

  return {
    ok: false,
    error:
      'Сетевая папка не подключена. Подключите папку в Профиле или запустите настольное приложение на УРМ.',
  };
}

function sanitizeFileId(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-zA-Z0-9а-яА-ЯёЁ_-]/g, '_')
      .replace(/_+/g, '_')
      .slice(0, 48) || 'operator'
  );
}

function formatTodayDateRu(): string {
  const now = new Date();
  const d = String(now.getDate()).padStart(2, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const y = now.getFullYear();
  return `${d}.${m}.${y}`;
}

/**
 * Бесконтактная фоновая отправка статистики сотрудника в сетевую папку группы
 */
export async function pushEmployeeStatsToUrmFolder(
  records: ShiftHistoryRecord[],
  stats: ShiftStats,
  overrideConfig?: UrmSyncConfig,
  overrideMonthlyArchives?: Record<string, MonthlyArchiveStats>
): Promise<{ ok: boolean; mode?: 'ipc' | 'fs_handle'; error?: string; timestamp?: number }> {
  const config = overrideConfig || loadUrmSyncConfig();
  if (!config.enabled) {
    return { ok: false, error: 'Автопередача выключена' };
  }

  const operatorName = (config.operatorName || config.operatorId || '').trim();
  const operatorId = sanitizeFileId(config.operatorId || operatorName || 'operator');
  if (!operatorName) {
    return { ok: false, error: 'Войдите в свой профиль в шапке для синхронизации статистики' };
  }

  const fileName = `stat_${operatorId}.mtsstat`;
  const taggedRecords: ShiftHistoryRecord[] = records.slice(0, 2000).map((r) => ({
    ...r,
    operatorId,
    operatorName,
    groupLeaderName: config.groupLeaderName?.trim() || undefined,
  }));

  const computedMonthlyArchives =
    overrideMonthlyArchives || recalculateMonthlyArchivesFromRecords(taggedRecords);

  const pkg: UrmEmployeeStatPackage = {
    version: 1,
    operatorId,
    operatorName,
    groupLeaderName: config.groupLeaderName?.trim() || '',
    updatedAt: Date.now(),
    todayDate: formatTodayDateRu(),
    todayStats: {
      totalCalls: stats.totalCallsCount || 0,
      savedCount: stats.savedCount || 0,
      refusedCount: stats.refusedCount || 0,
      unreachableCount: stats.unreachableCount || 0,
      readyTimeSeconds: stats.readyTimeSeconds || 0,
    },
    monthlyArchives: computedMonthlyArchives,
    records: taggedRecords,
  };

  const encrypted = encryptStatPackage(pkg);

  // 1. Сначала пробуем прямой сетевой путь через Electron IPC (если в .exe есть мост)
  const api = getElectronBridge();
  if (api && typeof api.urmSyncWrite === 'function' && config.networkFolderPath.trim()) {
    const res = await api.urmSyncWrite(config.networkFolderPath.trim(), fileName, encrypted);
    if (res.ok) {
      return { ok: true, mode: 'ipc', timestamp: Date.now() };
    }
  }

  // 2. Если работаем через чистый update.asar на прежнем .exe — пишем через сохраненный доступ к сетевой папке
  const dirHandle = await getDirectoryHandleFromIdb();
  if (dirHandle) {
    try {
      const granted = await ensureDirPermission(dirHandle, 'readwrite');
      if (granted) {
        const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(encrypted);
        await writable.close();
        return { ok: true, mode: 'fs_handle', timestamp: Date.now() };
      }
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Не удалось записать файл в сетевую папку',
      };
    }
  }

  return {
    ok: false,
    error: 'Подключите сетевую папку кнопкой «Подключить папку» или проверьте путь',
  };
}

/**
 * Сбор и расшифровка статистики всех сотрудников из общей папки (для Рустама / ВС / РГ)
 */
export async function fetchAllDepartmentStatsFromUrmFolder(
  overrideConfig?: UrmSyncConfig
): Promise<{
  ok: boolean;
  packages: UrmEmployeeStatPackage[];
  allRecords: ShiftHistoryRecord[];
  error?: string;
  timestamp: number;
}> {
  const config = overrideConfig || loadUrmSyncConfig();
  const packages: UrmEmployeeStatPackage[] = [];

  // 1. Сначала пробуем чтение по прямому пути через Electron IPC
  let readSuccess = false;
  const effectiveFolderPath = config.networkFolderPath.trim() || DEFAULT_URM_NETWORK_PATH;

  if (hasNativeUrmIpcBridge() && effectiveFolderPath) {
    const res = await readAllViaElectronWithFallback(effectiveFolderPath);
    if (res.ok && Array.isArray(res.files)) {
      readSuccess = true;
      for (const f of res.files) {
        const pkg = decryptStatPackage(f.content);
        if (pkg) {
          packages.push(pkg);
        }
      }
    }
  }

  // 2. Фоллбэк: чтение через подключенную папку FileSystemDirectoryHandle (работает в update.asar и браузере)
  if (!readSuccess) {
    const dirHandle = await getDirectoryHandleFromIdb();
    if (dirHandle) {
      try {
        const granted = await ensureDirPermission(dirHandle, 'read');
        if (granted) {
          readSuccess = true;
          const iter = (dirHandle as unknown as {
            values: () => AsyncIterable<FileSystemHandle>;
          }).values();
          for await (const entry of iter) {
            if (
              entry.kind === 'file' &&
              (entry.name.endsWith('.mtsstat') ||
                (entry.name.startsWith('stat_') && entry.name.endsWith('.json')))
            ) {
              try {
                const file = await (entry as FileSystemFileHandle).getFile();
                const text = await file.text();
                const pkg = decryptStatPackage(text);
                if (pkg) {
                  packages.push(pkg);
                }
              } catch {
                // пропускаем файл, если он в этот момент перезаписывается
              }
            }
          }
        }
      } catch (err) {
        return {
          ok: false,
          packages: [],
          allRecords: [],
          error: err instanceof Error ? err.message : 'Ошибка чтения сетевой папки',
          timestamp: Date.now(),
        };
      }
    }
  }

  // 3. Фоллбэк: локальный HTTP-мост http://127.0.0.1:8000 (если запущен для браузерного теста)
  if (!readSuccess) {
    const bridgeRes = await readFilesViaLocalHttpBridge(effectiveFolderPath);
    if (bridgeRes.ok) {
      readSuccess = true;
      for (const f of bridgeRes.files) {
        const pkg = decryptStatPackage(f.content);
        if (pkg) {
          packages.push(pkg);
        }
      }
    }
  }

  if (!readSuccess) {
    return {
      ok: false,
      packages: [],
      allRecords: [],
      error: 'Сетевая папка не подключена или недоступна',
      timestamp: Date.now(),
    };
  }

  // Сортируем сотрудников по времени активности (самые свежие сверху)
  packages.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

  // Собираем все записи с привязкой к сотруднику и его РГ
  const mergedRecords: ShiftHistoryRecord[] = [];
  for (const pkg of packages) {
    for (const r of pkg.records || []) {
      mergedRecords.push({
        ...r,
        id: `${pkg.operatorId}__${r.id}`,
        operatorId: pkg.operatorId,
        operatorName: pkg.operatorName,
        groupLeaderName: pkg.groupLeaderName || r.groupLeaderName || '',
      });
    }
  }

  mergedRecords.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

  return {
    ok: true,
    packages,
    allRecords: mergedRecords,
    timestamp: Date.now(),
  };
}

/**
 * Удаление конкретной записи из файла сотрудника stat_<логин>.mtsstat (доступно ТОЛЬКО РГ и ВС)
 * с пересчётом показателей за соответствующий месяц/смену без затрагивания нового месяца.
 */
export async function deleteEmployeeRecordInUrmFolder(
  compositeOrRawId: string,
  operatorIdHint?: string,
  overrideConfig?: UrmSyncConfig
): Promise<{
  ok: boolean;
  updatedPackage?: UrmEmployeeStatPackage;
  deletedRecord?: ShiftHistoryRecord;
  error?: string;
}> {
  const config = overrideConfig || loadUrmSyncConfig();
  if (!config.isSupervisorReader) {
    return { ok: false, error: 'Удаление записей доступно только руководителям (РГ / ВС)' };
  }

  let targetOpId = (operatorIdHint || '').trim();
  let rawRecordId = compositeOrRawId;

  if (targetOpId && compositeOrRawId.startsWith(`${targetOpId}__`)) {
    rawRecordId = compositeOrRawId.slice(targetOpId.length + 2);
  } else if (compositeOrRawId.includes('__')) {
    const sepIdx = compositeOrRawId.indexOf('__');
    if (!targetOpId) {
      targetOpId = compositeOrRawId.slice(0, sepIdx);
    }
    rawRecordId = compositeOrRawId.slice(sepIdx + 2);
  }

  if (!targetOpId) {
    targetOpId = (config.operatorId || config.operatorName || '').trim();
  }
  const safeOpId = sanitizeFileId(targetOpId || 'operator');
  const fileName = `stat_${safeOpId}.mtsstat`;

  let pkg: UrmEmployeeStatPackage | null = null;
  let sourceMode: 'ipc' | 'fs_handle' | null = null;

  const api = getElectronBridge();
  if (
    api &&
    typeof api.urmSyncReadAll === 'function' &&
    typeof api.urmSyncWrite === 'function' &&
    config.networkFolderPath.trim()
  ) {
    try {
      const res = await api.urmSyncReadAll(config.networkFolderPath.trim());
      if (res.ok && Array.isArray(res.files)) {
        const matchedFile = res.files.find((f) => f.fileName === fileName);
        if (matchedFile?.content) {
          pkg = decryptStatPackage(matchedFile.content);
          sourceMode = 'ipc';
        }
      }
    } catch {
      // fallback to handle
    }
  }

  let dirHandle: FileSystemDirectoryHandle | null = null;
  if (!pkg) {
    dirHandle = await getDirectoryHandleFromIdb();
    if (dirHandle) {
      try {
        const granted = await ensureDirPermission(dirHandle, 'readwrite');
        if (granted) {
          const fh = await dirHandle.getFileHandle(fileName, { create: false });
          const file = await fh.getFile();
          pkg = decryptStatPackage(await file.text());
          if (pkg) {
            sourceMode = 'fs_handle';
          }
        }
      } catch {
        // file not found
      }
    }
  }

  if (!pkg || !sourceMode) {
    return { ok: false, error: 'Файл статистики сотрудника не найден в сетевой папке' };
  }

  const targetIdx = (pkg.records || []).findIndex(
    (r) => r.id === rawRecordId || r.id === compositeOrRawId
  );
  if (targetIdx === -1) {
    return { ok: false, error: 'Запись не найдена в файле сотрудника' };
  }

  const deletedRecord = pkg.records[targetIdx];
  const nextRecords = pkg.records.filter((_, idx) => idx !== targetIdx);

  const moscowTodayIso = getMoscowDateIso();
  const moscowMonthKey = moscowTodayIso.slice(0, 7);
  const recIso = recordDateToMoscowIso(deletedRecord);
  const recMonthKey = recIso ? recIso.slice(0, 7) : moscowMonthKey;

  const nextTodayStats = { ...pkg.todayStats };
  const isCountableOutcome =
    !deletedRecord.deletedByOperator &&
    deletedRecord.type !== 'Удален' &&
    deletedRecord.shareDirection !== 'received';

  // Пересчитываем текущие дневные счётчики ТОЛЬКО если запись относится к текущему месяцу и дате todayDate (не закрытый прошлый месяц)
  if (
    isCountableOutcome &&
    recMonthKey === moscowMonthKey &&
    pkg.todayDate &&
    deletedRecord.date === pkg.todayDate
  ) {
    nextTodayStats.totalCalls = Math.max(0, (nextTodayStats.totalCalls || 0) - 1);
    if (
      deletedRecord.type === 'MNP' ||
      deletedRecord.type === 'По времени' ||
      (deletedRecord.type as string) === 'По просьбе' ||
      deletedRecord.type === 'АВТО'
    ) {
      nextTodayStats.savedCount = Math.max(0, (nextTodayStats.savedCount || 0) - 1);
    } else if (deletedRecord.type === 'Отказ') {
      nextTodayStats.refusedCount = Math.max(0, (nextTodayStats.refusedCount || 0) - 1);
    } else if (
      deletedRecord.type === 'Недозвон (По времени)' ||
      deletedRecord.type === 'Недозвон (Авто)'
    ) {
      nextTodayStats.unreachableCount = Math.max(0, (nextTodayStats.unreachableCount || 0) - 1);
    }
  }

  const nextMonthlyArchives = recalculateMonthlyArchivesFromRecords(nextRecords);
  const updatedPkg: UrmEmployeeStatPackage = {
    ...pkg,
    updatedAt: Date.now(),
    todayStats: nextTodayStats,
    monthlyArchives: nextMonthlyArchives,
    records: nextRecords,
  };

  const encrypted = encryptStatPackage(updatedPkg);

  if (sourceMode === 'ipc' && api?.urmSyncWrite) {
    const writeRes = await api.urmSyncWrite(config.networkFolderPath.trim(), fileName, encrypted);
    if (!writeRes.ok) {
      return { ok: false, error: writeRes.error || 'Не удалось сохранить изменения в файл' };
    }
    return { ok: true, updatedPackage: updatedPkg, deletedRecord };
  }

  if (sourceMode === 'fs_handle' && dirHandle) {
    const granted = await ensureDirPermission(dirHandle, 'readwrite');
    if (!granted) {
      return { ok: false, error: 'Нет прав на запись в сетевую папку' };
    }
    const fh = await dirHandle.getFileHandle(fileName, { create: true });
    const writable = await fh.createWritable();
    await writable.write(encrypted);
    await writable.close();
    return { ok: true, updatedPackage: updatedPkg, deletedRecord };
  }

  return { ok: false, error: 'Не удалось обновить файл сотрудника' };
}

// ======================== СЕТЕВАЯ СИНХРОНИЗАЦИЯ ПЛАНОВ КПЭ, ПОРОГОВ И ПРОФИЛЕЙ ========================

const ORG_CONFIG_FILENAME = 'stat_org_config_v1.mtsstat';
const STORAGE_ORG_CONFIG_SYNCED_AT_KEY = 'mts_org_config_synced_at_v1';
const STORAGE_ORG_ACCOUNTS_KEY = 'mts_supervisor_accounts_list_v1';
const STORAGE_ORG_ACTIVE_SESSION_KEY = 'mts_urm_active_account_session_v1';

export interface OrgAccountRecord {
  login: string;
  password?: string;
  fullName?: string;
  groupLeaderName?: string;
  vsLogin?: string;
  rgLogin?: string;
  secretPin?: string;
  pinLength?: number;
  createdAt?: number;
  isSupervisorReader?: boolean;
  role?: UrmUserRole;
  windowsLogin?: string;
}

export interface OrgConfigNetworkPackage {
  version: 1;
  updatedAt: number;
  updatedBy: string;
  kpiTargets: GroupKpiTargetsConfig;
  accounts: OrgAccountRecord[];
}

export function migrateOrgAccountsHierarchy<T extends OrgAccountRecord>(accounts: T[]): T[] {
  const normalized = accounts
    .filter((acc) => acc && typeof acc.login === 'string' && acc.login.trim())
    .map((acc) => normalizeOrgAccountRecord(acc));

  const byLogin = new Map<string, T>();
  const byName = new Map<string, T>();
  for (const acc of normalized) {
    const loginKey = acc.login.trim().toLowerCase();
    byLogin.set(loginKey, acc);
    const nameKey = (acc.fullName || '').trim().toLowerCase();
    if (nameKey && !byName.has(nameKey)) {
      byName.set(nameKey, acc);
    }
  }

  return normalized.map((acc) => {
    const role = resolveAccountRole(acc);
    const selfLower = acc.login.trim().toLowerCase();

    if (role === 'rg') {
      return {
        ...acc,
        role: 'rg' as UrmUserRole,
        isSupervisorReader: true,
        vsLogin: undefined,
        rgLogin: undefined,
        groupLeaderName: undefined,
      };
    }

    if (role === 'vs') {
      let rgLogin = acc.rgLogin?.trim() || undefined;
      if (rgLogin) {
        const rgTarget = byLogin.get(rgLogin.toLowerCase());
        if (rgTarget && (resolveAccountRole(rgTarget) !== 'rg' || rgLogin.toLowerCase() === selfLower)) {
          rgLogin = undefined;
        }
      }
      if (!rgLogin && acc.groupLeaderName) {
        const legacyKey = acc.groupLeaderName.trim().toLowerCase();
        const match = byLogin.get(legacyKey) || byName.get(legacyKey);
        if (match && resolveAccountRole(match) === 'rg' && match.login.trim().toLowerCase() !== selfLower) {
          rgLogin = match.login.trim();
        }
      }
      const rgTarget = rgLogin ? byLogin.get(rgLogin.toLowerCase()) : undefined;
      const groupLeaderName = rgTarget
        ? (rgTarget.fullName || rgTarget.login).trim()
        : acc.groupLeaderName?.trim() || undefined;

      return {
        ...acc,
        role: 'vs' as UrmUserRole,
        isSupervisorReader: true,
        vsLogin: undefined,
        rgLogin,
        groupLeaderName,
      };
    }

    // role === 'expert'
    let vsLogin = acc.vsLogin?.trim() || undefined;
    let rgLogin = acc.rgLogin?.trim() || undefined;

    if (vsLogin) {
      const vsTarget = byLogin.get(vsLogin.toLowerCase());
      if (vsTarget) {
        const targetRole = resolveAccountRole(vsTarget);
        if (targetRole === 'rg') {
          rgLogin = vsTarget.login.trim();
          vsLogin = undefined;
        } else if (targetRole !== 'vs' || vsLogin.toLowerCase() === selfLower) {
          vsLogin = undefined;
        }
      }
    }

    if (rgLogin) {
      const rgTarget = byLogin.get(rgLogin.toLowerCase());
      if (rgTarget && (resolveAccountRole(rgTarget) !== 'rg' || rgLogin.toLowerCase() === selfLower)) {
        rgLogin = undefined;
      }
    }

    if (!vsLogin && !rgLogin && acc.groupLeaderName) {
      const legacyKey = acc.groupLeaderName.trim().toLowerCase();
      const match = byLogin.get(legacyKey) || byName.get(legacyKey);
      if (match && match.login.trim().toLowerCase() !== selfLower) {
        const matchRole = resolveAccountRole(match);
        if (matchRole === 'vs') {
          vsLogin = match.login.trim();
        } else if (matchRole === 'rg') {
          rgLogin = match.login.trim();
        }
      }
    }

    // Если эксперт привязан к ВС, прямое rgLogin не дублируем, чтобы при переходе ВС к другому РГ эксперт следовал за своим ВС
    if (vsLogin) {
      rgLogin = undefined;
    }

    const vsTarget = vsLogin ? byLogin.get(vsLogin.toLowerCase()) : undefined;
    const rgTarget = !vsLogin && rgLogin ? byLogin.get(rgLogin.toLowerCase()) : undefined;
    const groupLeaderName = vsTarget
      ? (vsTarget.fullName || vsTarget.login).trim()
      : rgTarget
      ? (rgTarget.fullName || rgTarget.login).trim()
      : acc.groupLeaderName?.trim() || undefined;

    return {
      ...acc,
      role: 'expert' as UrmUserRole,
      isSupervisorReader: false,
      vsLogin,
      rgLogin,
      groupLeaderName,
    };
  });
}

export function loadOrgAccountsFromStorage(): OrgAccountRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_ORG_ACCOUNTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return migrateOrgAccountsHierarchy(parsed as OrgAccountRecord[]);
      }
    }
  } catch {
    // ignore
  }
  return [];
}

function loadLocalOrgAccounts(): OrgAccountRecord[] {
  return loadOrgAccountsFromStorage();
}

export function isAccountUnassigned(
  acc: Pick<OrgAccountRecord, 'role' | 'isSupervisorReader' | 'vsLogin' | 'rgLogin' | 'groupLeaderName'>,
  allAccounts?: OrgAccountRecord[]
): boolean {
  const role = resolveAccountRole(acc);
  if (role === 'rg') return false;
  if (role === 'vs') {
    return !(acc.rgLogin && acc.rgLogin.trim());
  }
  if (acc.vsLogin && acc.vsLogin.trim()) return false;
  if (acc.rgLogin && acc.rgLogin.trim()) return false;
  if (acc.groupLeaderName && acc.groupLeaderName.trim() && allAccounts) {
    const legacyKey = acc.groupLeaderName.trim().toLowerCase();
    const matched = allAccounts.find(
      (item) =>
        item.login.trim().toLowerCase() === legacyKey ||
        (item.fullName || '').trim().toLowerCase() === legacyKey
    );
    if (matched && isSupervisorRole(resolveAccountRole(matched))) {
      return false;
    }
  }
  return true;
}

export function getProfileSupervisorCaption(
  account: {
    login?: string;
    role?: unknown;
    isSupervisorReader?: boolean;
    vsLogin?: string;
    rgLogin?: string;
    groupLeaderName?: string;
  },
  allAccounts?: OrgAccountRecord[]
): { label: string; value: string; isAssigned: boolean } | null {
  const role = resolveAccountRole(account);
  if (role === 'rg') return null;

  const roster = allAccounts || loadOrgAccountsFromStorage();
  const findByLogin = (login?: string) => {
    const key = (login || '').trim().toLowerCase();
    if (!key) return undefined;
    return roster.find((a) => a.login.trim().toLowerCase() === key);
  };
  const findByNameOrLogin = (nameOrLogin?: string) => {
    const key = (nameOrLogin || '').trim().toLowerCase();
    if (!key) return undefined;
    return roster.find(
      (a) =>
        a.login.trim().toLowerCase() === key ||
        (a.fullName || '').trim().toLowerCase() === key
    );
  };

  if (role === 'vs') {
    if (account.rgLogin?.trim()) {
      const rgAcc = findByLogin(account.rgLogin);
      const displayName = formatPersonFullName(
        rgAcc?.fullName || account.groupLeaderName || account.rgLogin
      );
      return { label: 'РГ', value: displayName || account.rgLogin.trim(), isAssigned: true };
    }
    if (account.groupLeaderName?.trim()) {
      const legacyMatch = findByNameOrLogin(account.groupLeaderName);
      if (legacyMatch && resolveAccountRole(legacyMatch) === 'rg') {
        const displayName = formatPersonFullName(legacyMatch.fullName || legacyMatch.login);
        return { label: 'РГ', value: displayName, isAssigned: true };
      }
      return {
        label: 'РГ',
        value: formatPersonFullName(account.groupLeaderName),
        isAssigned: true,
      };
    }
    return { label: 'РГ', value: 'не назначен', isAssigned: false };
  }

  // role === 'expert'
  if (account.vsLogin?.trim()) {
    const vsAcc = findByLogin(account.vsLogin);
    const displayName = formatPersonFullName(
      vsAcc?.fullName || account.groupLeaderName || account.vsLogin
    );
    return { label: 'ВС', value: displayName || account.vsLogin.trim(), isAssigned: true };
  }
  if (account.rgLogin?.trim()) {
    const rgAcc = findByLogin(account.rgLogin);
    const displayName = formatPersonFullName(
      rgAcc?.fullName || account.groupLeaderName || account.rgLogin
    );
    return { label: 'РГ', value: displayName || account.rgLogin.trim(), isAssigned: true };
  }
  if (account.groupLeaderName?.trim()) {
    const legacyMatch = findByNameOrLogin(account.groupLeaderName);
    if (legacyMatch) {
      const matchRole = resolveAccountRole(legacyMatch);
      const displayName = formatPersonFullName(legacyMatch.fullName || legacyMatch.login);
      if (matchRole === 'rg') {
        return { label: 'РГ', value: displayName, isAssigned: true };
      }
      if (matchRole === 'vs') {
        return { label: 'ВС', value: displayName, isAssigned: true };
      }
    }
    return {
      label: 'ВС',
      value: formatPersonFullName(account.groupLeaderName),
      isAssigned: true,
    };
  }
  return { label: 'Подгруппа', value: 'не назначена', isAssigned: false };
}

export interface GroupHierarchyFilterOption {
  value: string;
  label: string;
}

export function buildGroupHierarchyOptions(
  accounts: OrgAccountRecord[],
  packages: Pick<UrmEmployeeStatPackage, 'groupLeaderName'>[] = [],
  builtinGroupNames: string[] = []
): GroupHierarchyFilterOption[] {
  const migrated = migrateOrgAccountsHierarchy(accounts);
  const options: GroupHierarchyFilterOption[] = [];
  const coveredSupervisorNames = new Set<string>();
  const coveredSupervisorLogins = new Set<string>();

  const rgList = migrated
    .filter((a) => resolveAccountRole(a) === 'rg')
    .sort((a, b) => (a.fullName || a.login).localeCompare(b.fullName || b.login, 'ru'));

  const vsList = migrated
    .filter((a) => resolveAccountRole(a) === 'vs')
    .sort((a, b) => (a.fullName || a.login).localeCompare(b.fullName || b.login, 'ru'));

  for (const rg of rgList) {
    const display = formatPersonFullName(rg.fullName || rg.login) || rg.login;
    options.push({
      value: `rg:${rg.login.trim()}`,
      label: `РГ: ${display}`,
    });
    coveredSupervisorLogins.add(rg.login.trim().toLowerCase());
    if (rg.fullName?.trim()) {
      coveredSupervisorNames.add(rg.fullName.trim().toLowerCase());
    }
  }

  for (const vs of vsList) {
    const display = formatPersonFullName(vs.fullName || vs.login) || vs.login;
    options.push({
      value: `vs:${vs.login.trim()}`,
      label: `ВС: ${display}`,
    });
    coveredSupervisorLogins.add(vs.login.trim().toLowerCase());
    if (vs.fullName?.trim()) {
      coveredSupervisorNames.add(vs.fullName.trim().toLowerCase());
    }
  }

  const legacyNames = new Set<string>();
  for (const rawName of [
    ...builtinGroupNames,
    ...packages.map((p) => p.groupLeaderName || ''),
  ]) {
    const trimmed = rawName.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (coveredSupervisorNames.has(lower) || coveredSupervisorLogins.has(lower)) continue;
    legacyNames.add(trimmed);
  }

  Array.from(legacyNames)
    .sort((a, b) => a.localeCompare(b, 'ru'))
    .forEach((name) => {
      options.push({
        value: `name:${name.toLowerCase()}`,
        label: formatPersonFullName(name) || name,
      });
    });

  return options;
}

export function matchesGroupHierarchyFilter(
  employeeId: string | undefined,
  legacyGroupLeaderName: string | undefined,
  selectedGroupFilter: string,
  accounts: OrgAccountRecord[]
): boolean {
  if (!selectedGroupFilter || selectedGroupFilter === 'all') return true;

  const migrated = migrateOrgAccountsHierarchy(accounts);
  const empIdLower = (employeeId || '').trim().toLowerCase();
  const legacyGroupLower = (legacyGroupLeaderName || '').trim().toLowerCase();
  const empAccount = empIdLower
    ? migrated.find((a) => a.login.trim().toLowerCase() === empIdLower)
    : undefined;

  if (selectedGroupFilter.startsWith('rg:')) {
    const targetRgLogin = selectedGroupFilter.slice(3).trim().toLowerCase();
    const rgAcc = migrated.find((a) => a.login.trim().toLowerCase() === targetRgLogin);
    const rgNameLower = (rgAcc?.fullName || '').trim().toLowerCase();

    const childVsAccounts = migrated.filter(
      (a) =>
        resolveAccountRole(a) === 'vs' &&
        (a.rgLogin?.trim().toLowerCase() === targetRgLogin ||
          (!a.rgLogin && rgNameLower && (a.groupLeaderName || '').trim().toLowerCase() === rgNameLower))
    );
    const childVsLogins = new Set(childVsAccounts.map((v) => v.login.trim().toLowerCase()));
    const childVsNames = new Set(
      childVsAccounts.map((v) => (v.fullName || '').trim().toLowerCase()).filter(Boolean)
    );

    const allowedIds = new Set<string>(childVsLogins);
    for (const acc of migrated) {
      if (resolveAccountRole(acc) !== 'expert') continue;
      const vsKey = (acc.vsLogin || '').trim().toLowerCase();
      const rgKey = (acc.rgLogin || '').trim().toLowerCase();
      const leaderLower = (acc.groupLeaderName || '').trim().toLowerCase();
      if (
        (vsKey && childVsLogins.has(vsKey)) ||
        (!vsKey && rgKey === targetRgLogin) ||
        (!vsKey && !rgKey && leaderLower && (childVsNames.has(leaderLower) || (rgNameLower && leaderLower === rgNameLower)))
      ) {
        allowedIds.add(acc.login.trim().toLowerCase());
      }
    }

    if (empAccount) {
      return allowedIds.has(empIdLower);
    }
    if (empIdLower && allowedIds.has(empIdLower)) {
      return true;
    }
    return Boolean(
      legacyGroupLower &&
        (childVsNames.has(legacyGroupLower) ||
          childVsLogins.has(legacyGroupLower) ||
          (rgNameLower && legacyGroupLower === rgNameLower) ||
          legacyGroupLower === targetRgLogin)
    );
  }

  if (selectedGroupFilter.startsWith('vs:')) {
    const targetVsLogin = selectedGroupFilter.slice(3).trim().toLowerCase();
    const vsAcc = migrated.find((a) => a.login.trim().toLowerCase() === targetVsLogin);
    const vsNameLower = (vsAcc?.fullName || '').trim().toLowerCase();

    const allowedIds = new Set<string>([targetVsLogin]);
    for (const acc of migrated) {
      if (resolveAccountRole(acc) !== 'expert') continue;
      const vsKey = (acc.vsLogin || '').trim().toLowerCase();
      const leaderLower = (acc.groupLeaderName || '').trim().toLowerCase();
      if (
        vsKey === targetVsLogin ||
        (!vsKey && !acc.rgLogin && vsNameLower && leaderLower === vsNameLower)
      ) {
        allowedIds.add(acc.login.trim().toLowerCase());
      }
    }

    if (empAccount) {
      return allowedIds.has(empIdLower);
    }
    if (empIdLower && allowedIds.has(empIdLower)) {
      return true;
    }
    return Boolean(
      legacyGroupLower &&
        ((vsNameLower && legacyGroupLower === vsNameLower) || legacyGroupLower === targetVsLogin)
    );
  }

  const targetNameLower = selectedGroupFilter.startsWith('name:')
    ? selectedGroupFilter.slice(5).trim().toLowerCase()
    : selectedGroupFilter.trim().toLowerCase();

  if (empAccount) {
    const resolvedLeader = (empAccount.groupLeaderName || '').trim().toLowerCase();
    return resolvedLeader === targetNameLower || legacyGroupLower === targetNameLower;
  }
  return legacyGroupLower === targetNameLower;
}

function mergeOrgAccounts(
  baseList: OrgAccountRecord[],
  incomingList: OrgAccountRecord[],
  preferIncoming: boolean
): OrgAccountRecord[] {
  const map = new Map<string, OrgAccountRecord>();
  for (const rawAcc of baseList) {
    if (rawAcc && typeof rawAcc.login === 'string' && rawAcc.login.trim()) {
      const acc = normalizeOrgAccountRecord(rawAcc);
      map.set(acc.login.trim().toLowerCase(), acc);
    }
  }
  for (const rawAcc of incomingList) {
    if (!rawAcc || typeof rawAcc.login !== 'string' || !rawAcc.login.trim()) continue;
    const acc = normalizeOrgAccountRecord(rawAcc);
    const key = acc.login.trim().toLowerCase();
    const existing = map.get(key);
    if (!existing) {
      map.set(key, acc);
    } else {
      const primary = preferIncoming ? acc : existing;
      const secondary = preferIncoming ? existing : acc;
      map.set(
        key,
        normalizeOrgAccountRecord({
          ...secondary,
          ...primary,
          vsLogin: primary.vsLogin,
          rgLogin: primary.rgLogin,
          groupLeaderName: primary.groupLeaderName,
        })
      );
    }
  }
  return migrateOrgAccountsHierarchy(Array.from(map.values()));
}

/**
 * Публикация планов КПЭ, порогов конверсии и профилей сотрудников в общую сетевую папку
 */
export async function publishOrgConfigToNetworkFolder(
  updatedBy: string
): Promise<{ ok: boolean; updatedAt: number; error?: string }> {
  try {
    const cfg = loadUrmSyncConfig();
    const cleanAuthor = updatedBy.trim() || cfg.operatorName?.trim() || cfg.operatorId?.trim() || 'Руководитель';
    const localAccounts = loadLocalOrgAccounts();
    let kpiTargetsToPublish = loadGroupKpiTargets();
    let mergedAccounts = localAccounts;

    const dirHandle = await getDirectoryHandleFromIdb();
    const folderPath = cfg.networkFolderPath.trim() || DEFAULT_URM_NETWORK_FOLDER_PATH;

    // Подчитываем существующий файл, чтобы не затереть чужие аккаунты и (для не-руководителя) планы КПЭ
    let existingRemote: OrgConfigNetworkPackage | null = null;
    let remoteReadSucceeded = false;
    let remoteFileNotFound = false;

    if (dirHandle && (await ensureDirPermission(dirHandle, 'readwrite'))) {
      try {
        const fh = await dirHandle.getFileHandle(ORG_CONFIG_FILENAME, { create: false });
        const file = await fh.getFile();
        existingRemote = JSON.parse(await file.text()) as OrgConfigNetworkPackage;
        remoteReadSucceeded = true;
      } catch (readErr) {
        const errName = readErr instanceof Error ? readErr.name : '';
        if (errName === 'NotFoundError') {
          remoteReadSucceeded = true;
          remoteFileNotFound = true;
        }
        existingRemote = null;
      }
    }

    if (!remoteReadSucceeded && hasNativeUrmIpcBridge() && folderPath) {
      const api = getElectronBridge();
      if (api?.urmSyncReadAll) {
        try {
          const readRes = await api.urmSyncReadAll(folderPath);
          if (readRes.ok) {
            remoteReadSucceeded = true;
            const found = (readRes.files || []).find(
              (f) => f.fileName === ORG_CONFIG_FILENAME || (f as { name?: string }).name === ORG_CONFIG_FILENAME
            );
            if (found?.content) {
              existingRemote = JSON.parse(found.content) as OrgConfigNetworkPackage;
            } else {
              remoteFileNotFound = true;
            }
          }
        } catch {
          existingRemote = null;
        }
      }
    }

    // Жёсткая защита: при пустом локальном списке никогда не перезаписываем сетевой файл вслепую
    if (localAccounts.length === 0 && !remoteReadSucceeded) {
      return {
        ok: false,
        updatedAt: Date.now(),
        error: 'Не удалось прочитать сетевой файл конфигурации — запись отменена',
      };
    }

    if (existingRemote) {
      if (Array.isArray(existingRemote.accounts)) {
        mergedAccounts = mergeOrgAccounts(existingRemote.accounts, localAccounts, true);
      }
      const localSyncedAt = Number(localStorage.getItem(STORAGE_ORG_CONFIG_SYNCED_AT_KEY) || '0') || 0;
      if (!cfg.isSupervisorReader && existingRemote.kpiTargets && (existingRemote.updatedAt || 0) > localSyncedAt) {
        kpiTargetsToPublish = existingRemote.kpiTargets;
      }
    }

    if (
      existingRemote &&
      Array.isArray(existingRemote.accounts) &&
      existingRemote.accounts.length > 0 &&
      mergedAccounts.length === 0
    ) {
      return {
        ok: false,
        updatedAt: Date.now(),
        error: 'Защита от перезаписи непустого реестра сотрудников пустым списком',
      };
    }

    if (localAccounts.length === 0 && !remoteFileNotFound && mergedAccounts.length === 0) {
      return {
        ok: false,
        updatedAt: Date.now(),
        error: 'Локальный список профилей пуст — запись в сетевой файл отменена',
      };
    }

    const now = Date.now();
    const payload: OrgConfigNetworkPackage = {
      version: 1,
      updatedAt: now,
      updatedBy: cleanAuthor,
      kpiTargets: kpiTargetsToPublish,
      accounts: mergedAccounts,
    };

    const serialized = JSON.stringify(payload, null, 2);

    if (dirHandle && (await ensureDirPermission(dirHandle, 'readwrite'))) {
      const fh = await dirHandle.getFileHandle(ORG_CONFIG_FILENAME, { create: true });
      const writable = await fh.createWritable();
      await writable.write(serialized);
      await writable.close();

      try {
        localStorage.setItem(STORAGE_ORG_CONFIG_SYNCED_AT_KEY, String(now));
      } catch {
        // ignore
      }
      return { ok: true, updatedAt: now };
    }

    if (hasNativeUrmIpcBridge() && folderPath) {
      const api = getElectronBridge();
      if (!api?.urmSyncWrite) {
        return { ok: false, updatedAt: now, error: 'IPC мост недоступен' };
      }
      const res = await api.urmSyncWrite(folderPath, ORG_CONFIG_FILENAME, serialized);
      if (!res.ok) {
        return { ok: false, updatedAt: now, error: res.error || 'Не удалось записать файл конфигурации' };
      }
      try {
        localStorage.setItem(STORAGE_ORG_CONFIG_SYNCED_AT_KEY, String(now));
      } catch {
        // ignore
      }
      return { ok: true, updatedAt: now };
    }

    const writtenViaHttp = await writeFileViaLocalHttpBridge(
      folderPath,
      ORG_CONFIG_FILENAME,
      serialized
    );
    if (writtenViaHttp) {
      try {
        localStorage.setItem(STORAGE_ORG_CONFIG_SYNCED_AT_KEY, String(now));
      } catch {
        // ignore
      }
      return { ok: true, updatedAt: now };
    }

    return {
      ok: false,
      updatedAt: now,
      error: 'Сетевая папка не подключена',
    };
  } catch (err) {
    return {
      ok: false,
      updatedAt: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Подхват планов КПЭ, порогов конверсии и профилей из общей сетевой папки
 */
export async function pullOrgConfigFromNetworkFolder(options?: {
  forceRead?: boolean;
}): Promise<{
  ok: boolean;
  updated: boolean;
  kpiTargetsUpdated: boolean;
  accountsUpdated: boolean;
  updatedAt?: number;
  updatedBy?: string;
  error?: string;
}> {
  try {
    const cfg = loadUrmSyncConfig();
    const effectiveFolderPath = cfg.networkFolderPath.trim() || DEFAULT_URM_NETWORK_PATH;
    const dirHandle = await getDirectoryHandleFromIdb();
    let incoming: OrgConfigNetworkPackage | null = null;

    if (dirHandle) {
      let readGranted = true;
      try {
        const h = dirHandle as unknown as {
          queryPermission?: (opts: { mode: string }) => Promise<string>;
        };
        if (typeof h.queryPermission === 'function') {
          readGranted = (await h.queryPermission({ mode: 'read' })) === 'granted';
        }
      } catch {
        readGranted = false;
      }

      if (readGranted) {
        try {
          const fh = await dirHandle.getFileHandle(ORG_CONFIG_FILENAME, { create: false });
          const file = await fh.getFile();
          incoming = JSON.parse(await file.text()) as OrgConfigNetworkPackage;
        } catch {
          // Если чтение через dirHandle не удалось, пробуем Electron IPC или локальный мост
          incoming = null;
        }
      }
    }

    if (!incoming && hasNativeUrmIpcBridge() && effectiveFolderPath) {
      const res = await readAllViaElectronWithFallback(effectiveFolderPath);
      if (res.ok) {
        const found = (res.files || []).find(
          (f) => f.fileName === ORG_CONFIG_FILENAME || (f as { name?: string }).name === ORG_CONFIG_FILENAME
        );
        if (found?.content) {
          incoming = JSON.parse(found.content) as OrgConfigNetworkPackage;
        }
      }
    }

    if (!incoming) {
      const bridgeRes = await readFilesViaLocalHttpBridge(effectiveFolderPath, [ORG_CONFIG_FILENAME]);
      if (bridgeRes.ok) {
        const found = bridgeRes.files.find(
          (f) => f.fileName === ORG_CONFIG_FILENAME || f.fileName.endsWith(`/${ORG_CONFIG_FILENAME}`)
        );
        if (found?.content) {
          try {
            incoming = JSON.parse(found.content) as OrgConfigNetworkPackage;
          } catch {
            incoming = null;
          }
        }
      }
    }

    if (!incoming || typeof incoming.updatedAt !== 'number') {
      return { ok: true, updated: false, kpiTargetsUpdated: false, accountsUpdated: false };
    }

    const localSyncedAt = Number(localStorage.getItem(STORAGE_ORG_CONFIG_SYNCED_AT_KEY) || '0') || 0;
    const isLocalAccountsEmpty = loadLocalOrgAccounts().length === 0;
    if (!options?.forceRead && !isLocalAccountsEmpty && incoming.updatedAt <= localSyncedAt) {
      return { ok: true, updated: false, kpiTargetsUpdated: false, accountsUpdated: false };
    }

    let kpiTargetsUpdated = false;
    if (incoming.kpiTargets && typeof incoming.kpiTargets === 'object') {
      const prevTargets = loadGroupKpiTargets();
      if (JSON.stringify(prevTargets) !== JSON.stringify(incoming.kpiTargets)) {
        kpiTargetsUpdated = true;
      }
      saveGroupKpiTargets(incoming.kpiTargets);
    }

    let accountsUpdated = false;
    if (Array.isArray(incoming.accounts)) {
      const prevAccounts = loadLocalOrgAccounts();
      const mergedAccounts = mergeOrgAccounts(prevAccounts, incoming.accounts, true);
      if (JSON.stringify(prevAccounts) !== JSON.stringify(mergedAccounts)) {
        accountsUpdated = true;
      }
      try {
        localStorage.setItem(STORAGE_ORG_ACCOUNTS_KEY, JSON.stringify(mergedAccounts));
      } catch {
        // ignore
      }

      // Синхронизируем роль, подгруппу и ФИО для текущего залогиненного пользователя
      let currentLogin = cfg.operatorId?.trim().toLowerCase() || '';
      if (!currentLogin) {
        try {
          const rawSession = localStorage.getItem(STORAGE_ORG_ACTIVE_SESSION_KEY);
          if (rawSession) {
            const parsedSession = JSON.parse(rawSession) as { login?: string };
            if (parsedSession?.login) {
              currentLogin = parsedSession.login.trim().toLowerCase();
            }
          }
        } catch {
          // ignore
        }
      }

      if (currentLogin) {
        const matchedAccount = mergedAccounts.find(
          (a) =>
            a.login.trim().toLowerCase() === currentLogin ||
            (a.windowsLogin && a.windowsLogin.trim().toLowerCase() === currentLogin)
        );
        if (matchedAccount) {
          const nextRole = resolveAccountRole(matchedAccount);
          const nextIsSupervisor = isSupervisorRole(nextRole);
          const nextGroup = (matchedAccount.groupLeaderName || '').trim();
          const nextVsLogin = matchedAccount.vsLogin?.trim() || undefined;
          const nextRgLogin = matchedAccount.rgLogin?.trim() || undefined;
          const nextName = (matchedAccount.fullName || matchedAccount.login).trim();

          if (
            nextIsSupervisor !== cfg.isSupervisorReader ||
            nextGroup !== (cfg.groupLeaderName || '').trim() ||
            (nextVsLogin || '') !== (cfg.vsLogin || '') ||
            (nextRgLogin || '') !== (cfg.rgLogin || '') ||
            (nextName && nextName !== cfg.operatorName)
          ) {
            saveUrmSyncConfig({
              ...cfg,
              operatorName: nextName || cfg.operatorName,
              groupLeaderName: nextGroup,
              vsLogin: nextVsLogin,
              rgLogin: nextRgLogin,
              isSupervisorReader: nextIsSupervisor,
            });
          }

          try {
            const rawSession = localStorage.getItem(STORAGE_ORG_ACTIVE_SESSION_KEY);
            if (rawSession) {
              const parsedSession = JSON.parse(rawSession) as OrgAccountRecord;
              if (
                parsedSession?.login?.trim().toLowerCase() === currentLogin ||
                (parsedSession?.windowsLogin &&
                  parsedSession.windowsLogin.trim().toLowerCase() === currentLogin)
              ) {
                localStorage.setItem(
                  STORAGE_ORG_ACTIVE_SESSION_KEY,
                  JSON.stringify({
                    ...parsedSession,
                    ...matchedAccount,
                    role: nextRole,
                    isSupervisorReader: nextIsSupervisor,
                    vsLogin: nextVsLogin,
                    rgLogin: nextRgLogin,
                    groupLeaderName: nextGroup || undefined,
                  })
                );
              }
            }
          } catch {
            // ignore
          }
        }
      }
    }

    try {
      localStorage.setItem(STORAGE_ORG_CONFIG_SYNCED_AT_KEY, String(incoming.updatedAt));
    } catch {
      // ignore
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mts-org-config-updated'));
    }

    return {
      ok: true,
      updated: kpiTargetsUpdated || accountsUpdated || incoming.updatedAt > localSyncedAt,
      kpiTargetsUpdated,
      accountsUpdated,
      updatedAt: incoming.updatedAt,
      updatedBy: incoming.updatedBy,
    };
  } catch (err) {
    return {
      ok: false,
      updated: false,
      kpiTargetsUpdated: false,
      accountsUpdated: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Безопасная автоидентификация сотрудника при запуске по системному логину Windows
 * и реестру профилей из общей сетевой папки (stat_org_config_v1.mtsstat)
 */
export async function identifyEmployeeByWindowsLogin(): Promise<{
  matched: boolean;
  windowsLogin: string;
  account: OrgAccountRecord | null;
}> {
  const osLogin = await detectOsUsername();
  if (!osLogin) {
    return { matched: false, windowsLogin: '', account: null };
  }

  // Подтягиваем актуальный реестр профилей из общей сетевой папки перед поиском
  await pullOrgConfigFromNetworkFolder({ forceRead: true }).catch(() => {});

  const osLower = osLogin.trim().toLowerCase();
  const accounts = loadLocalOrgAccounts();
  const found = accounts.find(
    (acc) =>
      (acc.windowsLogin && acc.windowsLogin.trim().toLowerCase() === osLower) ||
      acc.login.trim().toLowerCase() === osLower
  );

  if (!found) {
    return { matched: false, windowsLogin: osLogin, account: null };
  }

  const resolvedRole = resolveAccountRole(found);
  const resolvedSupervisor = isSupervisorRole(resolvedRole);
  const normalizedAccount: OrgAccountRecord = {
    ...found,
    role: resolvedRole,
    isSupervisorReader: resolvedSupervisor,
    windowsLogin: found.windowsLogin || osLogin,
  };

  const displayName = (normalizedAccount.fullName || normalizedAccount.login).trim();
  const currentCfg = loadUrmSyncConfig();
  saveUrmSyncConfig({
    ...currentCfg,
    enabled: true,
    operatorId: normalizedAccount.login.trim(),
    operatorName: displayName,
    groupLeaderName: (normalizedAccount.groupLeaderName || '').trim(),
    vsLogin: normalizedAccount.vsLogin,
    rgLogin: normalizedAccount.rgLogin,
    isSupervisorReader: resolvedSupervisor,
  });

  try {
    localStorage.setItem(STORAGE_ORG_ACTIVE_SESSION_KEY, JSON.stringify(normalizedAccount));
    localStorage.setItem('mts_share_sender_name_v1', displayName);
  } catch {
    // ignore
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('mts-org-config-updated'));
  }

  return {
    matched: true,
    windowsLogin: osLogin,
    account: normalizedAccount,
  };
}

/**
 * Автоподключение пути УРМ по умолчанию и первичная синхронизация на чистом ПК (до входа в профиль)
 */
export async function ensureDefaultUrmPathAndInitialSync(): Promise<{
  bridgeAvailable: boolean;
  hasFolderHandle: boolean;
}> {
  try {
    const rawCfg = localStorage.getItem(STORAGE_URM_SYNC_CONFIG_KEY);
    if (!rawCfg) {
      const initialCfg = loadUrmSyncConfig();
      localStorage.setItem(STORAGE_URM_SYNC_CONFIG_KEY, JSON.stringify(initialCfg));
    } else {
      const parsed = JSON.parse(rawCfg) as Partial<UrmSyncConfig>;
      if (!parsed.networkFolderPath || !String(parsed.networkFolderPath).trim()) {
        localStorage.setItem(
          STORAGE_URM_SYNC_CONFIG_KEY,
          JSON.stringify({ ...loadUrmSyncConfig(), networkFolderPath: DEFAULT_URM_NETWORK_PATH })
        );
      }
    }
  } catch {
    // ignore
  }

  const [dirHandle, bridgeAvailable] = await Promise.all([
    getDirectoryHandleFromIdb().catch(() => null),
    checkLocalHttpBridgeAvailable(true).catch(() => false),
  ]);

  await pullOrgConfigFromNetworkFolder({ forceRead: true }).catch(() => {});

  return {
    bridgeAvailable,
    hasFolderHandle: Boolean(dirHandle),
  };
}

/**
 * Поиск или восстановление профиля сотрудника при входе по логину:
 * 1. Принудительно подтягивает stat_org_config_v1.mtsstat из сетевой папки / локального моста
 * 2. Если не найден в реестре — проверяет наличие личного файла stat_<логин>.mtsstat
 */
export async function findOrRestoreEmployeeAccountFromNetwork(
  rawLogin: string
): Promise<OrgAccountRecord | null> {
  const cleanLogin = rawLogin.trim();
  if (!cleanLogin) return null;
  const lowerLogin = cleanLogin.toLowerCase();

  await pullOrgConfigFromNetworkFolder({ forceRead: true }).catch(() => null);

  const localAccounts = loadLocalOrgAccounts();
  const matchedInRegistry = localAccounts.find(
    (acc) =>
      acc.login.trim().toLowerCase() === lowerLogin ||
      (acc.windowsLogin || '').trim().toLowerCase() === lowerLogin
  );
  if (matchedInRegistry) {
    return matchedInRegistry;
  }

  // Если сотрудника нет в общем реестре — ищем его личный файл stat_<логин>.mtsstat
  const cfg = loadUrmSyncConfig();
  const effectiveFolderPath = cfg.networkFolderPath.trim() || DEFAULT_URM_NETWORK_PATH;
  const safeId = sanitizeFileId(cleanLogin);
  const candidateNames = Array.from(
    new Set([`stat_${safeId}.mtsstat`, `stat_${lowerLogin}.mtsstat`])
  );

  let matchedPkg: UrmEmployeeStatPackage | null = null;

  const dirHandle = await getDirectoryHandleFromIdb();
  if (dirHandle && (await ensureDirPermission(dirHandle, 'read'))) {
    for (const fileName of candidateNames) {
      try {
        const fh = await dirHandle.getFileHandle(fileName, { create: false });
        const file = await fh.getFile();
        const pkg = decryptStatPackage(await file.text());
        if (pkg) {
          matchedPkg = pkg;
          break;
        }
      } catch {
        // try next
      }
    }

    if (!matchedPkg) {
      try {
        const iter = (dirHandle as unknown as {
          values: () => AsyncIterable<FileSystemHandle>;
        }).values();
        for await (const entry of iter) {
          if (entry.kind === 'file' && entry.name.endsWith('.mtsstat')) {
            try {
              const file = await (entry as FileSystemFileHandle).getFile();
              const pkg = decryptStatPackage(await file.text());
              if (pkg && pkg.operatorId.trim().toLowerCase() === lowerLogin) {
                matchedPkg = pkg;
                break;
              }
            } catch {
              // ignore
            }
          }
        }
      } catch {
        // ignore
      }
    }
  }

  if (!matchedPkg && hasNativeUrmIpcBridge() && effectiveFolderPath) {
    const res = await readAllViaElectronWithFallback(effectiveFolderPath);
    if (res.ok && Array.isArray(res.files)) {
      for (const f of res.files) {
        if (!f.fileName.endsWith('.mtsstat')) continue;
        const pkg = decryptStatPackage(f.content);
        if (
          pkg &&
          (pkg.operatorId.trim().toLowerCase() === lowerLogin ||
            candidateNames.some((n) => n.toLowerCase() === f.fileName.toLowerCase()))
        ) {
          matchedPkg = pkg;
          break;
        }
      }
    }
  }

  if (!matchedPkg) {
    const bridgeRes = await readFilesViaLocalHttpBridge(effectiveFolderPath, candidateNames);
    if (bridgeRes.ok) {
      for (const f of bridgeRes.files) {
        const pkg = decryptStatPackage(f.content);
        if (
          pkg &&
          (pkg.operatorId.trim().toLowerCase() === lowerLogin ||
            candidateNames.some((n) => n.toLowerCase() === f.fileName.toLowerCase()))
        ) {
          matchedPkg = pkg;
          break;
        }
      }
    }
  }

  if (!matchedPkg) {
    return null;
  }

  const builtinInfo = BUILTIN_GROUP_EMPLOYEES.find(
    (b) => b.operatorId.trim().toLowerCase() === lowerLogin
  );
  const restoredRole = normalizeUserRole(matchedPkg.role, false);
  const restored: OrgAccountRecord = {
    login: matchedPkg.operatorId?.trim() || cleanLogin,
    password: '',
    fullName: (matchedPkg.operatorName || builtinInfo?.operatorName || cleanLogin).trim(),
    groupLeaderName:
      (matchedPkg.groupLeaderName || builtinInfo?.groupLeaderName || '').trim() || undefined,
    role: restoredRole,
    isSupervisorReader: isSupervisorRole(restoredRole),
    createdAt: Date.now(),
  };

  try {
    const merged = mergeOrgAccounts(loadLocalOrgAccounts(), [restored], false);
    localStorage.setItem(STORAGE_ORG_ACCOUNTS_KEY, JSON.stringify(merged));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mts-org-config-updated'));
    }
  } catch {
    // ignore
  }

  return restored;
}

