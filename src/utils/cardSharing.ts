import { ClientLead, CallStatus, ShiftHistoryType } from '../types';
import {
  getDirectoryHandleFromIdb,
  hasNativeUrmIpcBridge,
  loadUrmSyncConfig,
} from './urmStatSync';

const SHARE_PREFIX = 'MTS-SHARE-V1::';
const RECEIPT_PREFIX = 'MTS-SAVED-OK::';
const SENDER_NAME_STORAGE_KEY = 'mts_share_sender_name_v1';
const PROCESSED_LEAD_NET_FILES_KEY = 'mts_processed_lead_net_files_v1';
const NETWORK_LEAD_SHARE_PREFIX = 'stat_lead_share_';
const NETWORK_LEAD_RECEIPT_PREFIX = 'stat_lead_receipt_';
const NETWORK_LEAD_EXT = '.mtsstat';

export interface SharedLeadItem {
  oid: string;        // Исходный ID карточки у отправителя
  odt: string;        // Дата первичного контакта у отправителя (ДД.ММ.ГГГГ)
  ph: string;         // Форматированный телефон
  rph: string;        // Чистые 11 цифр
  ct: string;         // Город
  rg: string;         // Регион
  utc: number;        // Часовой пояс UTC
  msk: number;        // Смещение от МСК
  lnk: string;        // Ссылка CRM
  nt: string;         // Заметка
  st: CallStatus;     // Статус
  att: number;        // Выполнено попыток
  max: number;        // Макс попыток
  remSec: number;     // Оставшееся время таймера в секундах на момент отправки
  tgtMs?: number;     // Точная целевая метка времени перезвона (ms) для живого отсчёта с вычетом прошедшего времени
  durMin: number;     // Длительность таймера в минутах
  agr: boolean;       // По договорённости («По времени»)
  autoF: boolean;     // Принудительный автоответчик
}

export interface SharedPackagePayload {
  v: 1;
  batchId?: string;   // Уникальный ID пакета («Умный бокс»)
  sender: string;     // Имя отправителя (или пустая строка)
  senderOperatorId?: string; // Логин/ID отправителя для обратной сетевой квитанции
  sentAt: number;     // Временная метка отправки (ms)
  sentTimeStr: string;// ЧЧ:ММ отправки
  leads: SharedLeadItem[];
}

export interface SavedReceiptItem {
  originalLeadId: string;
  originalDate?: string;
  rawPhone: string;
  formattedPhone: string;
  city: string;
  link?: string;
  notes?: string;
  finalStatus: 'saved' | 'refused' | 'unreachable' | 'returned_to_sender';
  historyType?: ShiftHistoryType;
  attemptCount?: number;
  remSec?: number; // Оставшееся время таймера при возврате неотработанного номера (Б.3)
}

export interface PendingBatchLeadInfo {
  oid: string;
  rph: string;
  ph: string;
  odt?: string;
}

export interface SavedReceiptPayload {
  v: 1;
  batchId?: string;
  batchTotal?: number;
  originalLeadId: string;
  originalDate?: string; // Дата первичного контакта у отправителя (ДД.ММ.ГГГГ)
  rawPhone: string;
  formattedPhone: string;
  city: string;
  link?: string;
  notes?: string;
  finalStatus?: 'saved' | 'refused' | 'unreachable' | 'returned_to_sender';
  historyType?: ShiftHistoryType;
  attemptCount?: number;
  remSec?: number;
  items?: SavedReceiptItem[]; // Все завершённые/возвращённые номера из «Умного бокса» (Вариант Б)
  pendingLeads?: PendingBatchLeadInfo[]; // Номера из пакета, которые ещё остались в очереди у получателя (Б.1)
  savedBy: string;    // Кто завершил (если указано имя)
  senderOperatorId?: string; // Логин/ID первоначального отправителя
  savedAt: number;
  savedTimeStr: string;
}

export type ParsedMtsPayload =
  | { type: 'share_package'; payload: SharedPackagePayload }
  | { type: 'saved_receipt'; payload: SavedReceiptPayload };

interface StoredSmartBoxBatch {
  batchId: string;
  sender: string;
  totalCount: number;
  expectedLeads: PendingBatchLeadInfo[];
  completedItems: Record<string, SavedReceiptItem>;
  updatedAt: number;
}

const SMART_BOX_STORAGE_KEY = 'mts_smart_box_batches_v1';

function loadSmartBoxBatches(): Record<string, StoredSmartBoxBatch> {
  try {
    const raw = localStorage.getItem(SMART_BOX_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, StoredSmartBoxBatch>;
  } catch {
    return {};
  }
}

function saveSmartBoxBatches(batches: Record<string, StoredSmartBoxBatch>): void {
  try {
    localStorage.setItem(SMART_BOX_STORAGE_KEY, JSON.stringify(batches));
  } catch {
    // ignore
  }
}

/**
 * Регистрация принятого пакета в памяти «Умного бокса» у получателя
 */
export function registerIncomingShareBatch(pkg: SharedPackagePayload): string {
  const batchId =
    pkg.batchId ||
    `batch_${pkg.sentAt || Date.now()}_${pkg.leads.map((l) => l.rph.slice(-4)).join('_')}`;
  const batches = loadSmartBoxBatches();
  const existing = batches[batchId];

  batches[batchId] = {
    batchId,
    sender: pkg.sender || existing?.sender || '',
    totalCount: pkg.leads.length,
    expectedLeads: pkg.leads.map((l) => ({
      oid: l.oid,
      rph: l.rph,
      ph: l.ph,
      odt: l.odt,
    })),
    completedItems: existing?.completedItems || {},
    updatedAt: Date.now(),
  };

  saveSmartBoxBatches(batches);
  return batchId;
}

function formatDateDdMmYyyy(ts: number): string {
  const d = new Date(ts || Date.now());
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
}

/**
 * Быстрая контрольная сумма FNV-1a (в 8-символьный hex) для 100% защиты от ложных срабатываний
 */
function computeChecksum(str: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0').toUpperCase();
}

function encodeUtf8Base64(jsonStr: string): string {
  const bytes = new TextEncoder().encode(jsonStr);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function decodeUtf8Base64(b64Url: string): string {
  const b64 = b64Url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  const binary = atob(b64 + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function loadSenderNameFromStorage(): string {
  try {
    return localStorage.getItem(SENDER_NAME_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

const LAST_CLIPBOARD_TOKEN_KEY = 'mts_last_clipboard_token_v1';

export function saveSenderNameToStorage(name: string): void {
  try {
    localStorage.setItem(SENDER_NAME_STORAGE_KEY, name.trim());
  } catch {
    // ignore
  }
}

/**
 * Запись токена передачи/результата в системный буфер обмена + резервный буфер приложения
 * (чтобы кнопка «Вставить из буфера обмена» работала даже если браузер/iframe блокирует readText)
 */
export async function writeMtsTokenToClipboard(token: string): Promise<void> {
  try {
    localStorage.setItem(LAST_CLIPBOARD_TOKEN_KEY, token);
  } catch {
    // ignore
  }
  try {
    await navigator.clipboard.writeText(token);
  } catch {
    // fallback via hidden textarea
    try {
      const ta = document.createElement('textarea');
      ta.value = token;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    } catch {
      // ignore
    }
  }
}

/**
 * Чтение из буфера обмена по кнопке «Вставить из буфера обмена» с резервным чтением токена
 */
export async function readClipboardTextWithFallback(): Promise<string> {
  try {
    const sysText = await navigator.clipboard.readText();
    if (sysText && sysText.trim()) {
      return sysText.trim();
    }
  } catch {
    // Если браузер/iframe запретил чтение системного буфера — берём из резервного буфера приложения
  }
  try {
    return localStorage.getItem(LAST_CLIPBOARD_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

/**
 * Сборка объекта пакета карточек для передачи по сети или кодирования в ссылку
 */
export function buildSharePackagePayload(
  leads: ClientLead[],
  senderName?: string,
  customBatchId?: string,
  senderOperatorId?: string
): SharedPackagePayload {
  const now = Date.now();
  const d = new Date(now);
  const sentTimeStr = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const cfg = loadUrmSyncConfig();
  const effectiveSender = (senderName ?? loadSenderNameFromStorage() ?? cfg.operatorName).trim();
  const effectiveSenderId = (senderOperatorId ?? cfg.operatorId ?? '').trim();
  const batchId =
    customBatchId || `batch_${now}_${Math.random().toString(36).substring(2, 7)}`;

  const items: SharedLeadItem[] = leads.map((l) => {
    const defaultDurationMs = (l.timerDurationMinutes || 30) * 60 * 1000;
    const remainingMs = l.targetCallbackTime ? l.targetCallbackTime - now : defaultDurationMs;
    const remSec = Math.max(0, Math.round(remainingMs / 1000));
    const tgtMs = l.targetCallbackTime || now + remSec * 1000;
    const origDate = l.sharedOriginalDate || formatDateDdMmYyyy(l.createdAt || now);
    return {
      oid: l.sharedOriginalLeadId || l.id,
      odt: origDate,
      ph: l.phone,
      rph: l.rawPhone,
      ct: l.city || '',
      rg: l.regionName || '',
      utc: l.timezoneUtc ?? 3,
      msk: l.timezoneMsk ?? 0,
      lnk: l.uniqueLink || '',
      nt: l.notes || '',
      st:
        l.status === 'saved' || l.status === 'refused' || l.status === 'unreachable'
          ? l.scheduledByAgreedTime
            ? 'callback'
            : 'answering_machine'
          : l.status,
      att: l.attemptCount ?? 0,
      max: l.maxAttempts || 3,
      remSec,
      tgtMs,
      durMin: l.timerDurationMinutes || 30,
      agr: Boolean(l.scheduledByAgreedTime),
      autoF: Boolean(l.isAnsweringMachineForced),
    };
  });

  return {
    v: 1,
    batchId,
    sender: effectiveSender,
    senderOperatorId: effectiveSenderId || undefined,
    sentAt: now,
    sentTimeStr,
    leads: items,
  };
}

/**
 * Формирование защищённой ссылки для передачи выбранных контактов коллеге
 */
export function createSharePackageLink(
  leads: ClientLead[],
  senderName?: string,
  customBatchId?: string,
  senderOperatorId?: string
): string {
  const payload = buildSharePackagePayload(leads, senderName, customBatchId, senderOperatorId);
  const json = JSON.stringify(payload);
  const encoded = encodeUtf8Base64(json);
  const checksum = computeChecksum(encoded);
  return `${SHARE_PREFIX}${checksum}::${encoded}`;
}

/**
 * Формирование обратной ссылки с результатом (Сохранен / Отказ / Недозвон 3/3 / Возврат + «Умный бокс» для пачки)
 * Возвращает токен, объект квитанции и сводку по боксу (сколько готово из скольки)
 */
export function recordLeadOutcomeInSmartBox(
  lead: ClientLead,
  options?: {
    finalStatus?: 'saved' | 'refused' | 'unreachable' | 'returned_to_sender';
    historyType?: ShiftHistoryType;
    attemptCount?: number;
    notes?: string;
    savedByName?: string;
  }
): {
  token: string;
  payload: SavedReceiptPayload;
  completedCount: number;
  totalCount: number;
  pendingCount: number;
  isMultiBatch: boolean;
} {
  const now = Date.now();
  const d = new Date(now);
  const savedTimeStr = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const finalStatus = options?.finalStatus || 'saved';
  const finalNotes = options?.notes !== undefined ? options.notes : lead.notes || '';
  const hasNotes = Boolean(finalNotes.trim().length > 0);
  const isAgreed =
    !lead.isAnsweringMachineForced &&
    Boolean(lead.scheduledByAgreedTime || lead.status === 'callback' || hasNotes);

  const defaultHistoryType: ShiftHistoryType =
    finalStatus === 'saved'
      ? isAgreed
        ? 'По времени'
        : 'АВТО'
      : finalStatus === 'refused'
      ? 'Отказ'
      : finalStatus === 'returned_to_sender'
      ? isAgreed
        ? 'По времени'
        : 'АВТО'
      : isAgreed
      ? 'Недозвон (По времени)'
      : 'Недозвон (Авто)';

  const remainingMs = lead.targetCallbackTime
    ? Math.max(0, lead.targetCallbackTime - now)
    : (lead.timerDurationMinutes || 30) * 60 * 1000;
  const remSec = Math.round(remainingMs / 1000);
  const origId = lead.sharedOriginalLeadId || lead.id;
  const origDate = lead.sharedOriginalDate || formatDateDdMmYyyy(lead.createdAt || now);

  const currentItem: SavedReceiptItem = {
    originalLeadId: origId,
    originalDate: origDate,
    rawPhone: lead.rawPhone,
    formattedPhone: lead.phone,
    city: lead.city || '',
    link: lead.uniqueLink || '',
    notes: finalNotes,
    finalStatus,
    historyType: options?.historyType || defaultHistoryType,
    attemptCount: options?.attemptCount ?? lead.attemptCount ?? 0,
    remSec,
  };

  const batchId = lead.sharedBatchId;
  const batches = loadSmartBoxBatches();
  const batchRecord = batchId ? batches[batchId] : undefined;

  let itemsList: SavedReceiptItem[] = [currentItem];
  let pendingLeads: PendingBatchLeadInfo[] = [];
  let totalCount = lead.sharedBatchTotal || 1;

  if (batchId && batchRecord) {
    batchRecord.completedItems[origId] = currentItem;
    batchRecord.updatedAt = now;
    saveSmartBoxBatches(batches);

    itemsList = Object.values(batchRecord.completedItems);
    totalCount = Math.max(batchRecord.totalCount, itemsList.length, lead.sharedBatchTotal || 1);
    const completedKeys = new Set(
      itemsList.flatMap((it) => [it.originalLeadId, it.rawPhone])
    );
    pendingLeads = batchRecord.expectedLeads.filter(
      (exp) => !completedKeys.has(exp.oid) && !completedKeys.has(exp.rph)
    );
  }

  const completedCount = itemsList.length;
  const pendingCount = Math.max(0, totalCount - completedCount);
  const isMultiBatch = totalCount > 1;

  const payload: SavedReceiptPayload = {
    v: 1,
    batchId,
    batchTotal: totalCount,
    originalLeadId: origId,
    originalDate: origDate,
    rawPhone: lead.rawPhone,
    formattedPhone: lead.phone,
    city: lead.city || '',
    link: lead.uniqueLink || '',
    notes: finalNotes,
    finalStatus,
    historyType: currentItem.historyType,
    attemptCount: currentItem.attemptCount,
    remSec,
    items: itemsList,
    pendingLeads: pendingLeads.length > 0 ? pendingLeads : undefined,
    savedBy: (options?.savedByName ?? loadSenderNameFromStorage()).trim(),
    senderOperatorId: lead.sharedFromOperatorId || undefined,
    savedAt: now,
    savedTimeStr,
  };

  const json = JSON.stringify(payload);
  const encoded = encodeUtf8Base64(json);
  const checksum = computeChecksum(encoded);
  const token = `${RECEIPT_PREFIX}${checksum}::${encoded}`;

  return {
    token,
    payload,
    completedCount,
    totalCount,
    pendingCount,
    isMultiBatch,
  };
}

/**
 * Обёртка для обратной совместимости (возвращает строку токена)
 */
export function createSavedReceiptToken(
  lead: ClientLead,
  options?: {
    finalStatus?: 'saved' | 'refused' | 'unreachable' | 'returned_to_sender';
    historyType?: ShiftHistoryType;
    attemptCount?: number;
    notes?: string;
    savedByName?: string;
  }
): string {
  return recordLeadOutcomeInSmartBox(lead, options).token;
}

/**
 * Строгий парсер вставленного текста:
 * - Возвращает null для ЛЮБЫХ обычных ссылок CRM, телефонов, городов, заметок.
 * - Срабатывает ТОЛЬКО если внутри есть точный токен MTS-SHARE-V1:: или MTS-SAVED-OK:: с верной контрольной суммой.
 */
export function parseMtsClipboardPayload(rawText: string): ParsedMtsPayload | null {
  if (!rawText || typeof rawText !== 'string') return null;
  const trimmed = rawText.trim();
  if (!trimmed.includes(SHARE_PREFIX) && !trimmed.includes(RECEIPT_PREFIX)) {
    return null;
  }

  // 1. Проверяем пакет контактов MTS-SHARE-V1::<8-hex>::<base64url>
  const shareMatch = trimmed.match(/MTS-SHARE-V1::([0-9A-F]{8})::([A-Za-z0-9\-_]+)/);
  if (shareMatch) {
    const [, checksum, encoded] = shareMatch;
    if (computeChecksum(encoded) !== checksum) return null;
    try {
      const json = decodeUtf8Base64(encoded);
      const parsed = JSON.parse(json) as SharedPackagePayload;
      if (parsed && parsed.v === 1 && Array.isArray(parsed.leads) && parsed.leads.length > 0) {
        return { type: 'share_package', payload: parsed };
      }
    } catch {
      return null;
    }
  }

  // 2. Проверяем обратную ссылку результата MTS-SAVED-OK::<8-hex>::<base64url>
  const receiptMatch = trimmed.match(/MTS-SAVED-OK::([0-9A-F]{8})::([A-Za-z0-9\-_]+)/);
  if (receiptMatch) {
    const [, checksum, encoded] = receiptMatch;
    if (computeChecksum(encoded) !== checksum) return null;
    try {
      const json = decodeUtf8Base64(encoded);
      const parsed = JSON.parse(json) as SavedReceiptPayload;
      if (
        parsed &&
        parsed.v === 1 &&
        typeof parsed.rawPhone === 'string' &&
        parsed.rawPhone.length >= 10
      ) {
        return { type: 'saved_receipt', payload: parsed };
      }
    } catch {
      return null;
    }
  }

  return null;
}

// ======================== ПРЯМАЯ ПЕРЕДАЧА КАРТОЧЕК И КВИТАНЦИЙ ЧЕРЕЗ ЛОКАЛЬНУЮ СЕТЬ ========================

export interface NetworkLeadSharePacket {
  kind: 'lead_share';
  packetId: string;
  targetOperatorId: string;
  targetOperatorName: string;
  senderOperatorId?: string;
  senderName: string;
  createdAt: number;
  payload: SharedPackagePayload;
}

export interface NetworkLeadReceiptPacket {
  kind: 'lead_receipt';
  packetId: string;
  senderOperatorId: string;
  senderName?: string;
  recipientOperatorId?: string;
  recipientName?: string;
  createdAt: number;
  receipt: SavedReceiptPayload;
}

interface ElectronLeadNetBridge {
  urmSyncWrite?: (
    folderPath: string,
    fileName: string,
    content: string
  ) => Promise<{ ok: boolean; error?: string }>;
  urmSyncReadAll?: (
    folderPath: string
  ) => Promise<{
    ok: boolean;
    files?: { fileName?: string; name?: string; content: string; mtimeMs?: number }[];
    error?: string;
  }>;
  urmSyncDelete?: (
    folderPath: string,
    fileName: string
  ) => Promise<{ ok: boolean; error?: string }>;
}

function getElectronLeadNetBridge(): ElectronLeadNetBridge | null {
  if (typeof window === 'undefined') return null;
  const api = (window as unknown as { electronAPI?: ElectronLeadNetBridge }).electronAPI;
  return api || null;
}

async function ensureNetFolderPermission(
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

function loadProcessedLeadNetFiles(): Set<string> {
  try {
    const raw = localStorage.getItem(PROCESSED_LEAD_NET_FILES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed.filter((x) => typeof x === 'string'));
    }
  } catch {
    // ignore
  }
  return new Set();
}

function saveProcessedLeadNetFiles(set: Set<string>): void {
  try {
    localStorage.setItem(
      PROCESSED_LEAD_NET_FILES_KEY,
      JSON.stringify(Array.from(set).slice(-400))
    );
  } catch {
    // ignore
  }
}

function normalizeIdentityToken(value?: string): string {
  return (value || '').trim().toLowerCase();
}

async function writeTransitFileToNetworkFolder(
  fileName: string,
  serializedContent: string
): Promise<{ ok: boolean; fileName?: string; error?: string }> {
  const dirHandle = await getDirectoryHandleFromIdb();
  if (dirHandle && (await ensureNetFolderPermission(dirHandle, 'readwrite', true))) {
    const fh = await dirHandle.getFileHandle(fileName, { create: true });
    const writable = await fh.createWritable();
    await writable.write(serializedContent);
    await writable.close();
    return { ok: true, fileName };
  }

  const cfg = loadUrmSyncConfig();
  const folderPath = cfg.networkFolderPath.trim();
  const api = getElectronLeadNetBridge();
  if (hasNativeUrmIpcBridge() && api?.urmSyncWrite && folderPath) {
    const res = await api.urmSyncWrite(folderPath, fileName, serializedContent);
    if (!res.ok) {
      return { ok: false, error: res.error || 'Не удалось записать файл в сетевую папку' };
    }
    return { ok: true, fileName };
  }

  return { ok: false, error: 'Сетевая папка не подключена' };
}

/**
 * Прямая отправка пакета карточек выбранному сотруднику через общую сетевую папку
 */
export async function sendLeadPackageToNetworkFolder(
  pkg: SharedPackagePayload,
  targetOperatorId: string,
  targetOperatorName: string
): Promise<{ ok: boolean; fileName?: string; error?: string }> {
  try {
    const cfg = loadUrmSyncConfig();
    const now = Date.now();
    const fileName = `${NETWORK_LEAD_SHARE_PREFIX}${now}_${Math.random().toString(36).slice(2, 6)}${NETWORK_LEAD_EXT}`;
    const packet: NetworkLeadSharePacket = {
      kind: 'lead_share',
      packetId: `lshare_${now}_${Math.random().toString(36).slice(2, 7)}`,
      targetOperatorId: targetOperatorId.trim(),
      targetOperatorName: targetOperatorName.trim(),
      senderOperatorId: (pkg.senderOperatorId || cfg.operatorId || '').trim() || undefined,
      senderName: (pkg.sender || cfg.operatorName || '').trim(),
      createdAt: now,
      payload: {
        ...pkg,
        senderOperatorId: (pkg.senderOperatorId || cfg.operatorId || '').trim() || undefined,
      },
    };
    return await writeTransitFileToNetworkFolder(fileName, JSON.stringify(packet));
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Ошибка отправки пакета карточек',
    };
  }
}

/**
 * Автоматическая отправка обратной квитанции по локальной сети первоначальному отправителю карточки
 */
export async function sendLeadReceiptToNetworkFolder(
  receipt: SavedReceiptPayload,
  senderOperatorId: string,
  senderName?: string
): Promise<{ ok: boolean; fileName?: string; error?: string }> {
  try {
    const targetSenderId = (senderOperatorId || receipt.senderOperatorId || '').trim();
    const targetSenderName = (senderName || '').trim();
    if (!targetSenderId && !targetSenderName) {
      return { ok: false, error: 'Отправитель карточки не указан' };
    }

    const cfg = loadUrmSyncConfig();
    const now = Date.now();
    const fileName = `${NETWORK_LEAD_RECEIPT_PREFIX}${now}_${Math.random().toString(36).slice(2, 6)}${NETWORK_LEAD_EXT}`;
    const packet: NetworkLeadReceiptPacket = {
      kind: 'lead_receipt',
      packetId: `lrcpt_${now}_${Math.random().toString(36).slice(2, 7)}`,
      senderOperatorId: targetSenderId,
      senderName: targetSenderName || undefined,
      recipientOperatorId: cfg.operatorId?.trim() || undefined,
      recipientName: (receipt.savedBy || cfg.operatorName || '').trim() || undefined,
      createdAt: now,
      receipt: {
        ...receipt,
        senderOperatorId: targetSenderId || receipt.senderOperatorId,
      },
    };
    return await writeTransitFileToNetworkFolder(fileName, JSON.stringify(packet));
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Ошибка отправки квитанции по сети',
    };
  }
}

/**
 * Опрос общей сетевой папки на наличие входящих карточек и квитанций для текущего сотрудника
 */
export async function pollNetworkLeadTransfers(
  myOperatorId: string,
  myFullName: string
): Promise<{
  ok: boolean;
  incomingPackages: SharedPackagePayload[];
  incomingReceipts: SavedReceiptPayload[];
  error?: string;
}> {
  const myId = normalizeIdentityToken(myOperatorId);
  const myName = normalizeIdentityToken(myFullName);
  if (!myId && !myName) {
    return { ok: true, incomingPackages: [], incomingReceipts: [] };
  }

  try {
    const rawFiles: { fileName: string; content: string }[] = [];
    const dirHandle = await getDirectoryHandleFromIdb();
    let usedDirHandle = false;

    if (dirHandle) {
      const canRead = await ensureNetFolderPermission(dirHandle, 'read', false);
      if (canRead) {
        usedDirHandle = true;
        const iter = (
          dirHandle as unknown as { values: () => AsyncIterable<FileSystemHandle> }
        ).values();
        for await (const entry of iter) {
          if (
            entry.kind === 'file' &&
            entry.name.endsWith(NETWORK_LEAD_EXT) &&
            (entry.name.startsWith(NETWORK_LEAD_SHARE_PREFIX) ||
              entry.name.startsWith(NETWORK_LEAD_RECEIPT_PREFIX))
          ) {
            try {
              const file = await (entry as FileSystemFileHandle).getFile();
              const text = await file.text();
              rawFiles.push({ fileName: entry.name, content: text });
            } catch {
              // файл мог ещё дописываться
            }
          }
        }
      }
    }

    const cfg = loadUrmSyncConfig();
    const folderPath = cfg.networkFolderPath.trim();
    const api = getElectronLeadNetBridge();

    if (!usedDirHandle && hasNativeUrmIpcBridge() && api?.urmSyncReadAll && folderPath) {
      const readRes = await api.urmSyncReadAll(folderPath);
      if (!readRes.ok) {
        return {
          ok: false,
          incomingPackages: [],
          incomingReceipts: [],
          error: readRes.error || 'Не удалось прочитать сетевую папку',
        };
      }
      for (const f of readRes.files || []) {
        const fName = f.fileName || f.name || '';
        if (
          fName.endsWith(NETWORK_LEAD_EXT) &&
          (fName.startsWith(NETWORK_LEAD_SHARE_PREFIX) ||
            fName.startsWith(NETWORK_LEAD_RECEIPT_PREFIX))
        ) {
          rawFiles.push({ fileName: fName, content: f.content });
        }
      }
    } else if (!usedDirHandle) {
      return { ok: true, incomingPackages: [], incomingReceipts: [] };
    }

    if (rawFiles.length === 0) {
      return { ok: true, incomingPackages: [], incomingReceipts: [] };
    }

    const processedFiles = loadProcessedLeadNetFiles();
    const shareCandidates: { fileName: string; packet: NetworkLeadSharePacket }[] = [];
    const receiptCandidates: { fileName: string; packet: NetworkLeadReceiptPacket }[] = [];

    for (const item of rawFiles) {
      if (processedFiles.has(item.fileName)) continue;
      try {
        const parsed = JSON.parse(item.content) as
          | NetworkLeadSharePacket
          | NetworkLeadReceiptPacket;
        if (!parsed || typeof parsed !== 'object') continue;
        if (
          parsed.kind === 'lead_share' &&
          parsed.payload &&
          Array.isArray(parsed.payload.leads) &&
          parsed.payload.leads.length > 0
        ) {
          shareCandidates.push({ fileName: item.fileName, packet: parsed });
        } else if (
          parsed.kind === 'lead_receipt' &&
          parsed.receipt &&
          typeof parsed.receipt.rawPhone === 'string' &&
          parsed.receipt.rawPhone.length >= 10
        ) {
          receiptCandidates.push({ fileName: item.fileName, packet: parsed });
        }
      } catch {
        // повреждённый или неполный json пропускаем
      }
    }

    shareCandidates.sort((a, b) => (a.packet.createdAt || 0) - (b.packet.createdAt || 0));
    receiptCandidates.sort((a, b) => (a.packet.createdAt || 0) - (b.packet.createdAt || 0));

    const incomingPackages: SharedPackagePayload[] = [];
    const incomingReceipts: SavedReceiptPayload[] = [];
    const filesToDelete: string[] = [];

    for (const { fileName, packet } of shareCandidates) {
      const tId = normalizeIdentityToken(packet.targetOperatorId);
      const tName = normalizeIdentityToken(packet.targetOperatorName);
      const isForMe =
        (Boolean(myId) && (tId === myId || tName === myId)) ||
        (Boolean(myName) && (tName === myName || tId === myName));
      if (!isForMe) continue;

      processedFiles.add(fileName);
      filesToDelete.push(fileName);
      incomingPackages.push({
        ...packet.payload,
        sender: packet.payload.sender || packet.senderName || '',
        senderOperatorId:
          packet.payload.senderOperatorId || packet.senderOperatorId || undefined,
      });
    }

    for (const { fileName, packet } of receiptCandidates) {
      const sId = normalizeIdentityToken(
        packet.senderOperatorId || packet.receipt?.senderOperatorId
      );
      const sName = normalizeIdentityToken(packet.senderName);
      const isForMe =
        (Boolean(myId) && (sId === myId || sName === myId)) ||
        (Boolean(myName) && (sName === myName || sId === myName));
      if (!isForMe) continue;

      processedFiles.add(fileName);
      filesToDelete.push(fileName);
      incomingReceipts.push(packet.receipt);
    }

    if (filesToDelete.length > 0) {
      saveProcessedLeadNetFiles(processedFiles);

      for (const fName of filesToDelete) {
        let deleted = false;
        if (usedDirHandle && dirHandle) {
          try {
            if (await ensureNetFolderPermission(dirHandle, 'readwrite', false)) {
              const remover = dirHandle as unknown as {
                removeEntry?: (name: string) => Promise<void>;
              };
              if (typeof remover.removeEntry === 'function') {
                await remover.removeEntry(fName);
                deleted = true;
              }
            }
          } catch {
            // ignore
          }
        }
        if (!deleted && api?.urmSyncDelete && folderPath) {
          try {
            await api.urmSyncDelete(folderPath, fName);
          } catch {
            // ignore
          }
        }
      }
    }

    return {
      ok: true,
      incomingPackages,
      incomingReceipts,
    };
  } catch (err) {
    return {
      ok: false,
      incomingPackages: [],
      incomingReceipts: [],
      error: err instanceof Error ? err.message : 'Ошибка чтения входящих карточек',
    };
  }
}
