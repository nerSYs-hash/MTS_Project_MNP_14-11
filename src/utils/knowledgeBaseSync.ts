import {
  getDirectoryHandleFromIdb,
  hasNativeUrmIpcBridge,
  loadUrmSyncConfig,
} from './urmStatSync';

export type CompetitorBrand = 'МегаФон' | 'Билайн' | 't2' | 'Yota' | 'Другие';

export interface KbImageAsset {
  id: string;
  dataUrl: string;
  width: number;
  height: number;
  caption?: string;
  origin: 'team' | 'personal';
  authorName?: string;
  createdAt: number;
}

export interface TmScriptBlock {
  id: string;
  title: string;
  speechText: string;
  tipText?: string;
  teamImageIds: string[];
  updatedAt: number;
  origin?: 'team' | 'personal';
}

export interface TmScriptStage {
  id: string;
  numberLabel: string;
  title: string;
  blocks: TmScriptBlock[];
  origin?: 'team' | 'personal';
  archivedFromTeam?: boolean;
}

export interface TmObjectionItem {
  id: string;
  triggerText: string;
  responseText: string;
  tipText?: string;
  teamImageIds: string[];
  updatedAt: number;
  origin?: 'team' | 'personal';
  archivedFromTeam?: boolean;
}

export interface TmScriptDocument {
  id: string;
  slotIndex: number; // 1..4
  title: string;
  subtitle: string;
  stages: TmScriptStage[];
  objections: TmObjectionItem[];
  updatedAt: number;
  updatedBy?: string;
}

export interface CompetitorOffer {
  id: string;
  brand: CompetitorBrand;
  tariffName: string;
  pricePerMonth: string;
  minutesText: string;
  gigabytesText: string;
  smsOrExtrasText?: string;
  pitfallsText: string;
  mtsRetentionArgument: string;
  teamImageIds: string[];
  updatedAt: number;
  updatedBy?: string;
  origin?: 'team' | 'personal';
  archivedFromTeam?: boolean;
}

export interface PersonalTextOverride {
  targetId: string;
  field: string;
  personalValue: string;
  baseTeamHash: string;
  updatedAt: number;
}

export interface PendingTeamConflict {
  id: string;
  scope: 'tm' | 'mnp';
  targetId: string;
  targetTitle: string;
  field: string;
  personalValue: string;
  incomingTeamValue: string;
  incomingAuthor: string;
  incomingAt: number;
}

export interface KbTeamLayer {
  revision: number;
  tmRevision: number;
  mnpRevision: number;
  updatedAt: number;
  updatedBy: string;
  updatedRole: string;
  comment?: string;
  tmScripts: TmScriptDocument[];
  competitorOffers: CompetitorOffer[];
}

export interface KbPersonalLayer {
  /** Личные текстовые правки поверх любых блоков команды: ключ `${targetId}::${field}` */
  textOverrides: Record<string, PersonalTextOverride>;
  /** Личные скриншоты сотрудника, прикрепленные к любому блоку ТМ или тарифу MNP: ключ targetId */
  personalImageIdsByTarget: Record<string, string[]>;
  /** Личные этапы, добавленные сотрудником в скрипты ТМ: ключ scriptId */
  customStagesByScript: Record<string, TmScriptStage[]>;
  /** Личные блоки внутри командных этапов: ключ stageId */
  customBlocksByStage: Record<string, TmScriptBlock[]>;
  /** Личные возражения внутри скриптов ТМ: ключ scriptId */
  customObjectionsByScript: Record<string, TmObjectionItem[]>;
  /** Личные карточки тарифов конкурентов MNP, созданные сотрудником */
  customCompetitorOffers: CompetitorOffer[];
  /** Неразрешенные конфликты, когда и сотрудник, и ВС/РГ изменили один и тот же текст */
  pendingConflicts: Record<string, PendingTeamConflict>;
}

export interface KbSyncSnapshot {
  id: string;
  createdAt: number;
  reason: string;
  teamRevision: number;
  teamLayer: KbTeamLayer;
  personalLayer: KbPersonalLayer;
}

const STORAGE_KB_TEAM_KEY = 'mts_kb_team_layer_v1';
const STORAGE_KB_PERSONAL_KEY = 'mts_kb_personal_layer_v1';
const STORAGE_KB_SNAPSHOTS_KEY = 'mts_kb_sync_snapshots_v1';
const STORAGE_MNP_PANEL_SIDE_KEY = 'mts_mnp_competitor_panel_side_v1';

const KB_IMAGE_IDB_NAME = 'mts_kb_images_db_v1';
const KB_IMAGE_IDB_STORE = 'kb_images';

/**
 * Имена файлов в сетевой папке совместимы со встроенным IPC-фильтром Electron:
 * - stat_kb_shared_v1.json (начинается со stat_ и заканчивается на .json)
 * - kb_img_<hash>.mtsstat (заканчивается на .mtsstat)
 */
const SHARED_MANIFEST_FILENAME = 'stat_kb_shared_v1.json';
const SHARED_IMG_PREFIX = 'kb_img_';
const SHARED_IMG_EXT = '.mtsstat';

export function computeFastHash(input: string): string {
  const str = String(input || '').trim();
  let h1 = 0xdeadbeef ^ str.length;
  let h2 = 0x41c6ce57 ^ str.length;
  for (let i = 0, ch; i < str.length; i++) {
    ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

// ======================== ДЕФОЛТНЫЙ СКЕЛЕТ 4 СКРИПТОВ ТМ ========================

export const DEFAULT_TM_SCRIPTS: TmScriptDocument[] = [
  {
    id: 'tm_script_1',
    slotIndex: 1,
    title: 'Скрипт ТМ №1',
    subtitle: 'Основной скрипт телемаркетинга (шаблон под документ Word №1)',
    updatedAt: Date.now(),
    updatedBy: 'Базовый шаблон',
    stages: [
      {
        id: 'tm1_stage_1',
        numberLabel: '01',
        title: 'Приветствие и установление контакта',
        blocks: [
          {
            id: 'tm1_b1',
            title: 'Основное приветствие',
            speechText:
              'Добрый день, [Имя Клиента]! Меня зовут [Имя Оператора], компания МТС. Звоню вам с персональным предложением по вашему номеру — займу буквально одну минуту?',
            tipText:
              'Говорите уверенно и доброжелательно. Сразу переходите к выгоде клиента без длинных пауз.',
            teamImageIds: [],
            updatedAt: Date.now(),
            origin: 'team',
          },
        ],
        origin: 'team',
      },
      {
        id: 'tm1_stage_2',
        numberLabel: '02',
        title: 'Выявление потребностей',
        blocks: [
          {
            id: 'tm1_b2',
            title: 'Уточнение профиля пользования',
            speechText:
              'Подскажите, вам сейчас важнее безлимитный интернет на высокой скорости, пакет минут для звонков на все сети или выгодная подписка для всей семьи?',
            tipText: 'Зафиксируйте ключевой приоритет клиента для адресной презентации тарифа.',
            teamImageIds: [],
            updatedAt: Date.now(),
            origin: 'team',
          },
        ],
        origin: 'team',
      },
      {
        id: 'tm1_stage_3',
        numberLabel: '03',
        title: 'Презентация предложения',
        blocks: [
          {
            id: 'tm1_b3',
            title: 'Озвучивание условий тарифа',
            speechText:
              'Специально для вашего номера открыты индивидуальные условия: полный пакет интернета и минут со скидкой, а также защита от спам-звонков и сервисы экосистемы МТС без доплат.',
            tipText: 'При необходимости прикрепите ниже скриншот памятки или таблицы параметров.',
            teamImageIds: [],
            updatedAt: Date.now(),
            origin: 'team',
          },
        ],
        origin: 'team',
      },
      {
        id: 'tm1_stage_4',
        numberLabel: '04',
        title: 'Завершение и подключение',
        blocks: [
          {
            id: 'tm1_b4',
            title: 'Фиксация согласия',
            speechText:
              'Активирую для вас эти условия прямо сейчас — номер и SIM-карта остаются прежними, все настройки придут в SMS в течение пары минут. Подключаем?',
            tipText: 'Чётко проговорите итоговую стоимость и дату вступления условий в силу.',
            teamImageIds: [],
            updatedAt: Date.now(),
            origin: 'team',
          },
        ],
        origin: 'team',
      },
    ],
    objections: [
      {
        id: 'tm1_obj_1',
        triggerText: 'Дорого / меня устраивает текущий тариф',
        responseText:
          'Понимаю вас! Именно поэтому я и звоню: в рамках персонального предложения вы получаете больше гигабайт и минут при сохранении комфортной цены без скрытых списаний.',
        tipText: 'Сравните стоимость 1 ГБ и дополнительных сервисов.',
        teamImageIds: [],
        updatedAt: Date.now(),
        origin: 'team',
      },
      {
        id: 'tm1_obj_2',
        triggerText: 'Я подумаю / пришлите в SMS',
        responseText:
          'Предложение сформировано индивидуально в системе на время звонка. Давайте я подключу его с тестовым периодом, а все условия сразу придут вам в SMS — если передумаете, вернётесь в 1 клик в приложении Мой МТС.',
        teamImageIds: [],
        updatedAt: Date.now(),
        origin: 'team',
      },
      {
        id: 'tm1_obj_3',
        triggerText: 'Мне ничего не нужно / нет времени',
        responseText:
          'Займу ровно 20 секунд: мы просто фиксируем за вашим номером скидку и расширенный пакет, чтобы вы не переплачивали в следующем месяце.',
        teamImageIds: [],
        updatedAt: Date.now(),
        origin: 'team',
      },
    ],
  },
  {
    id: 'tm_script_2',
    slotIndex: 2,
    title: 'Скрипт ТМ №2',
    subtitle: 'Второй сценарий продаж (шаблон под документ Word №2)',
    updatedAt: Date.now(),
    updatedBy: 'Базовый шаблон',
    stages: [
      {
        id: 'tm2_stage_1',
        numberLabel: '01',
        title: 'Приветствие и повод звонка',
        blocks: [
          {
            id: 'tm2_b1',
            title: 'Речевой модуль входа',
            speechText:
              'Здравствуйте, [Имя Клиента]! Это [Имя Оператора], МТС. Загрузите сюда ваш второй документ Word (.docx) или отредактируйте этапы вручную.',
            tipText: 'Нажмите «Импорт .docx» сверху, чтобы автоматически разбить ваш Word-файл на этапы.',
            teamImageIds: [],
            updatedAt: Date.now(),
            origin: 'team',
          },
        ],
        origin: 'team',
      },
      {
        id: 'tm2_stage_2',
        numberLabel: '02',
        title: 'Выявление потребности и презентация',
        blocks: [
          {
            id: 'tm2_b2',
            title: 'Ключевое предложение',
            speechText: 'Место для текста основного предложения по Скрипту ТМ №2.',
            teamImageIds: [],
            updatedAt: Date.now(),
            origin: 'team',
          },
        ],
        origin: 'team',
      },
      {
        id: 'tm2_stage_3',
        numberLabel: '03',
        title: 'Закрытие сделки',
        blocks: [
          {
            id: 'tm2_b3',
            title: 'Итоговая фиксация',
            speechText: 'Место для резюме условий и оформления согласия по Скрипту ТМ №2.',
            teamImageIds: [],
            updatedAt: Date.now(),
            origin: 'team',
          },
        ],
        origin: 'team',
      },
    ],
    objections: [
      {
        id: 'tm2_obj_1',
        triggerText: 'У меня уже всё подключено',
        responseText:
          'Отлично! Мы обновляем ваш пакет до новой версии с дополнительной выгодой без потери текущих бонусов.',
        teamImageIds: [],
        updatedAt: Date.now(),
        origin: 'team',
      },
    ],
  },
  {
    id: 'tm_script_3',
    slotIndex: 3,
    title: 'Скрипт ТМ №3',
    subtitle: 'Третий сценарий продаж (шаблон под документ Word №3)',
    updatedAt: Date.now(),
    updatedBy: 'Базовый шаблон',
    stages: [
      {
        id: 'tm3_stage_1',
        numberLabel: '01',
        title: 'Приветствие и установление контакта',
        blocks: [
          {
            id: 'tm3_b1',
            title: 'Речевой модуль входа',
            speechText:
              'Добрый день, [Имя Клиента]! Скелет для Скрипта ТМ №3 готов к загрузке вашего документа Word или ручному редактированию.',
            teamImageIds: [],
            updatedAt: Date.now(),
            origin: 'team',
          },
        ],
        origin: 'team',
      },
      {
        id: 'tm3_stage_2',
        numberLabel: '02',
        title: 'Презентация и аргументация',
        blocks: [
          {
            id: 'tm3_b2',
            title: 'Аргументы выгоды',
            speechText: 'Добавьте сюда блоки аргументации или вставьте скриншоты таблиц (Ctrl+V).',
            teamImageIds: [],
            updatedAt: Date.now(),
            origin: 'team',
          },
        ],
        origin: 'team',
      },
    ],
    objections: [
      {
        id: 'tm3_obj_1',
        triggerText: 'Не интересует / занят',
        responseText: 'Понимаю, поэтому сразу к сути: персональная скидка закрепляется за номером за 15 секунд.',
        teamImageIds: [],
        updatedAt: Date.now(),
        origin: 'team',
      },
    ],
  },
  {
    id: 'tm_script_4',
    slotIndex: 4,
    title: 'Скрипт ТМ №4',
    subtitle: 'Четвёртый сценарий продаж (шаблон под документ Word №4)',
    updatedAt: Date.now(),
    updatedBy: 'Базовый шаблон',
    stages: [
      {
        id: 'tm4_stage_1',
        numberLabel: '01',
        title: 'Приветствие и контакт',
        blocks: [
          {
            id: 'tm4_b1',
            title: 'Речевой модуль входа',
            speechText:
              'Добрый день, [Имя Клиента]! Скелет для Скрипта ТМ №4 готов к наполнению из файла Word (.docx) или прямому редактированию.',
            teamImageIds: [],
            updatedAt: Date.now(),
            origin: 'team',
          },
        ],
        origin: 'team',
      },
      {
        id: 'tm4_stage_2',
        numberLabel: '02',
        title: 'Основная часть и закрытие',
        blocks: [
          {
            id: 'tm4_b2',
            title: 'Условия и оформление',
            speechText: 'Текст презентации и закрытия сделки для Скрипта ТМ №4.',
            teamImageIds: [],
            updatedAt: Date.now(),
            origin: 'team',
          },
        ],
        origin: 'team',
      },
    ],
    objections: [
      {
        id: 'tm4_obj_1',
        triggerText: 'Посоветуюсь с близкими',
        responseText:
          'Конечно! Давайте зафиксируем промо-условия на номере сейчас, чтобы бронь не сгорела, а решение примете спокойно вместе с близкими.',
        teamImageIds: [],
        updatedAt: Date.now(),
        origin: 'team',
      },
    ],
  },
];

// ======================== ДЕФОЛТНЫЕ УСЛОВИЯ КОНКУРЕНТОВ MNP ========================

export const DEFAULT_COMPETITOR_OFFERS: CompetitorOffer[] = [
  {
    id: 'mnp_comp_megafon_1',
    brand: 'МегаФон',
    tariffName: 'МегаТариф / Промо MNP',
    pricePerMonth: '690 ₽/мес',
    minutesText: '600 мин',
    gigabytesText: '35 ГБ',
    smsOrExtrasText: 'Мессенджеры безлимит, раздача с ограничениями в промо-версиях',
    pitfallsText:
      'Промо-скидка часто действует только первые 3–6 месяцев, далее базовая цена вырастает. Безлимиты («МегаСилы») требуют ручного выбора и могут отключаться при смене параметров.',
    mtsRetentionArgument:
      'В МТС фиксируем постоянную персональную скидку без скрытого повышения через 3 месяца, честную раздачу интернета и сохранение всех накопленных сервисов.',
    teamImageIds: [],
    updatedAt: Date.now(),
    updatedBy: 'База MNP',
    origin: 'team',
  },
  {
    id: 'mnp_comp_beeline_1',
    brand: 'Билайн',
    tariffName: 'Тариф UP (Конструктор)',
    pricePerMonth: '650 ₽/мес',
    minutesText: '500 мин',
    gigabytesText: '30 ГБ',
    smsOrExtrasText: 'Апперы с разными бонусами на выбор',
    pitfallsText:
      'При уменьшении пакета в конструкторе теряются дополнительные опции. В ряде регионов покрытие 4G внутри помещений и за городом уступает сети МТС.',
    mtsRetentionArgument:
      'Предлагаем персональный тариф удержания МТС с готовым максимальным пакетом ГБ и минут дешевле конструктора и стабильным покрытием.',
    teamImageIds: [],
    updatedAt: Date.now(),
    updatedBy: 'База MNP',
    origin: 'team',
  },
  {
    id: 'mnp_comp_t2_1',
    brand: 't2',
    tariffName: 'Мой онлайн+ (перенос номера)',
    pricePerMonth: '600 ₽/мес',
    minutesText: '600 мин',
    gigabytesText: '35 ГБ',
    smsOrExtrasText: 'Перенос остатков только при своевременной оплате день в день',
    pitfallsText:
      'При просрочке абонентской платы даже на 1 час все накопленные остатки минут и ГБ сгорают полностью. Отсутствует стандарт 2G (GSM) во многих регионах для кнопочных устройств и автосигнализаций.',
    mtsRetentionArgument:
      'В МТС даём гарантированную скидку на абонентскую плату сразу в день обращения, широкое покрытие всех стандартов связи и бесплатную защиту от спама.',
    teamImageIds: [],
    updatedAt: Date.now(),
    updatedBy: 'База MNP',
    origin: 'team',
  },
  {
    id: 'mnp_comp_yota_1',
    brand: 'Yota',
    tariffName: 'Конструктор Yota для смартфона',
    pricePerMonth: '580 ₽/мес',
    minutesText: '400 мин',
    gigabytesText: '30 ГБ',
    smsOrExtrasText: 'Безлимитные приложения оплачиваются отдельно за каждую иконку',
    pitfallsText:
      'Каждое безлимитное приложение (видео, соцсети, музыка) добавляет +40..120 ₽ к чеку — итоговая сумма оказывается выше пакетного тарифа МТС.',
    mtsRetentionArgument:
      'В персональном тарифе МТС все нужные безлимиты и большой пакет трафика уже включены в единую сниженную стоимость.',
    teamImageIds: [],
    updatedAt: Date.now(),
    updatedBy: 'База MNP',
    origin: 'team',
  },
];

// ======================== ЗАГРУЗКА И СОХРАНЕНИЕ СЛОЁВ ========================

export function loadKbTeamLayer(): KbTeamLayer {
  try {
    const raw = localStorage.getItem(STORAGE_KB_TEAM_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as KbTeamLayer;
      if (parsed && Array.isArray(parsed.tmScripts) && Array.isArray(parsed.competitorOffers)) {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return {
    revision: 1,
    tmRevision: 1,
    mnpRevision: 1,
    updatedAt: Date.now(),
    updatedBy: 'Система',
    updatedRole: 'Базовая сборка',
    tmScripts: DEFAULT_TM_SCRIPTS,
    competitorOffers: DEFAULT_COMPETITOR_OFFERS,
  };
}

export function saveKbTeamLayer(layer: KbTeamLayer): void {
  try {
    localStorage.setItem(STORAGE_KB_TEAM_KEY, JSON.stringify(layer));
    window.dispatchEvent(new CustomEvent('mts-kb-updated'));
  } catch {
    // ignore
  }
}

export function loadKbPersonalLayer(): KbPersonalLayer {
  const empty: KbPersonalLayer = {
    textOverrides: {},
    personalImageIdsByTarget: {},
    customStagesByScript: {},
    customBlocksByStage: {},
    customObjectionsByScript: {},
    customCompetitorOffers: [],
    pendingConflicts: {},
  };
  try {
    const raw = localStorage.getItem(STORAGE_KB_PERSONAL_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ...empty,
        ...parsed,
        textOverrides: parsed.textOverrides || {},
        personalImageIdsByTarget: parsed.personalImageIdsByTarget || {},
        customStagesByScript: parsed.customStagesByScript || {},
        customBlocksByStage: parsed.customBlocksByStage || {},
        customObjectionsByScript: parsed.customObjectionsByScript || {},
        customCompetitorOffers: Array.isArray(parsed.customCompetitorOffers)
          ? parsed.customCompetitorOffers
          : [],
        pendingConflicts: parsed.pendingConflicts || {},
      };
    }
  } catch {
    // ignore
  }
  return empty;
}

export function saveKbPersonalLayer(layer: KbPersonalLayer): void {
  try {
    localStorage.setItem(STORAGE_KB_PERSONAL_KEY, JSON.stringify(layer));
    window.dispatchEvent(new CustomEvent('mts-kb-updated'));
  } catch {
    // ignore
  }
}

export function loadMnpPanelSide(): 'left' | 'right' {
  try {
    const val = localStorage.getItem(STORAGE_MNP_PANEL_SIDE_KEY);
    if (val === 'left' || val === 'right') return val;
  } catch {
    // ignore
  }
  return 'right';
}

export function saveMnpPanelSide(side: 'left' | 'right'): void {
  try {
    localStorage.setItem(STORAGE_MNP_PANEL_SIDE_KEY, side);
  } catch {
    // ignore
  }
}

// ======================== ТОЧКИ ОТКАТА (ДО 5 РЕВИЗИЙ) ========================

export function loadKbSnapshots(): KbSyncSnapshot[] {
  try {
    const raw = localStorage.getItem(STORAGE_KB_SNAPSHOTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

export function createKbRollbackSnapshot(reason: string): void {
  try {
    const currentTeam = loadKbTeamLayer();
    const currentPersonal = loadKbPersonalLayer();
    const list = loadKbSnapshots();
    const snap: KbSyncSnapshot = {
      id: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: Date.now(),
      reason,
      teamRevision: currentTeam.revision,
      teamLayer: currentTeam,
      personalLayer: currentPersonal,
    };
    const next = [snap, ...list].slice(0, 5);
    localStorage.setItem(STORAGE_KB_SNAPSHOTS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

export function restoreKbSnapshot(snapshotId: string): boolean {
  const list = loadKbSnapshots();
  const found = list.find((s) => s.id === snapshotId);
  if (!found) return false;
  saveKbTeamLayer(found.teamLayer);
  saveKbPersonalLayer(found.personalLayer);
  return true;
}

// ======================== РАБОТА С ЛИЧНЫМИ ПРАВКАМИ И КОНФЛИКТАМИ ========================

export function getOverrideKey(targetId: string, field: string): string {
  return `${targetId}::${field}`;
}

export function getEffectiveText(
  personal: KbPersonalLayer,
  targetId: string,
  field: string,
  teamValue: string
): { text: string; isPersonalEdited: boolean; conflict?: PendingTeamConflict } {
  const key = getOverrideKey(targetId, field);
  const ov = personal.textOverrides[key];
  const conflict = personal.pendingConflicts[key];
  if (ov && typeof ov.personalValue === 'string') {
    return {
      text: ov.personalValue,
      isPersonalEdited: ov.personalValue.trim() !== String(teamValue || '').trim(),
      conflict,
    };
  }
  return {
    text: teamValue || '',
    isPersonalEdited: false,
    conflict,
  };
}

export function setPersonalTextEdit(
  targetId: string,
  field: string,
  newValue: string,
  currentTeamValue: string
): KbPersonalLayer {
  const personal = loadKbPersonalLayer();
  const key = getOverrideKey(targetId, field);
  const trimmedNew = newValue;
  const trimmedTeam = currentTeamValue || '';

  if (trimmedNew.trim() === trimmedTeam.trim()) {
    delete personal.textOverrides[key];
  } else {
    personal.textOverrides[key] = {
      targetId,
      field,
      personalValue: trimmedNew,
      baseTeamHash: computeFastHash(trimmedTeam),
      updatedAt: Date.now(),
    };
  }
  saveKbPersonalLayer(personal);
  return personal;
}

export function resolvePendingConflict(
  conflictKey: string,
  resolution: 'append_below' | 'accept_team' | 'keep_personal'
): KbPersonalLayer {
  const personal = loadKbPersonalLayer();
  const conflict = personal.pendingConflicts[conflictKey];
  if (!conflict) return personal;

  createKbRollbackSnapshot(`Разрешение конфликта: ${conflict.targetTitle}`);

  if (resolution === 'accept_team') {
    delete personal.textOverrides[conflictKey];
  } else if (resolution === 'append_below') {
    const mergedText = `${conflict.personalValue.trim()}\n\n— Обновление от ${conflict.incomingAuthor}:\n${conflict.incomingTeamValue.trim()}`;
    personal.textOverrides[conflictKey] = {
      targetId: conflict.targetId,
      field: conflict.field,
      personalValue: mergedText,
      baseTeamHash: computeFastHash(conflict.incomingTeamValue),
      updatedAt: Date.now(),
    };
  } else {
    // keep_personal: оставляем текст сотрудника и обновляем базовый хеш, чтобы плашка закрылась
    personal.textOverrides[conflictKey] = {
      targetId: conflict.targetId,
      field: conflict.field,
      personalValue: conflict.personalValue,
      baseTeamHash: computeFastHash(conflict.incomingTeamValue),
      updatedAt: Date.now(),
    };
  }

  delete personal.pendingConflicts[conflictKey];
  saveKbPersonalLayer(personal);
  return personal;
}

export function attachPersonalImageToTarget(targetId: string, imageId: string): KbPersonalLayer {
  const personal = loadKbPersonalLayer();
  const existing = personal.personalImageIdsByTarget[targetId] || [];
  if (!existing.includes(imageId)) {
    personal.personalImageIdsByTarget[targetId] = [...existing, imageId];
    saveKbPersonalLayer(personal);
  }
  return personal;
}

export function removeImageFromTarget(
  targetId: string,
  imageId: string,
  allowRemoveFromTeam: boolean
): { team: KbTeamLayer; personal: KbPersonalLayer } {
  const personal = loadKbPersonalLayer();
  const team = loadKbTeamLayer();

  const pList = personal.personalImageIdsByTarget[targetId] || [];
  if (pList.includes(imageId)) {
    personal.personalImageIdsByTarget[targetId] = pList.filter((id) => id !== imageId);
    saveKbPersonalLayer(personal);
  }

  if (allowRemoveFromTeam) {
    let teamChanged = false;
    for (const script of team.tmScripts) {
      for (const st of script.stages) {
        for (const b of st.blocks) {
          if (b.id === targetId && b.teamImageIds.includes(imageId)) {
            b.teamImageIds = b.teamImageIds.filter((id) => id !== imageId);
            teamChanged = true;
          }
        }
      }
      for (const obj of script.objections) {
        if (obj.id === targetId && obj.teamImageIds.includes(imageId)) {
          obj.teamImageIds = obj.teamImageIds.filter((id) => id !== imageId);
          teamChanged = true;
        }
      }
    }
    for (const offer of team.competitorOffers) {
      if (offer.id === targetId && offer.teamImageIds.includes(imageId)) {
        offer.teamImageIds = offer.teamImageIds.filter((id) => id !== imageId);
        teamChanged = true;
      }
    }
    if (teamChanged) {
      saveKbTeamLayer(team);
    }
  }

  return { team, personal };
}

// ======================== БЕЗОПАСНОЕ ТРЁХСТОРОННЕЕ СЛИЯНИЕ ОБНОВЛЕНИЙ ОТ ВС/РГ ========================

function collectAllTeamTextFields(layer: KbTeamLayer): Record<string, { value: string; title: string; scope: 'tm' | 'mnp' }> {
  const map: Record<string, { value: string; title: string; scope: 'tm' | 'mnp' }> = {};

  for (const script of layer.tmScripts || []) {
    map[getOverrideKey(script.id, 'title')] = {
      value: script.title,
      title: `Скрипт №${script.slotIndex}`,
      scope: 'tm',
    };
    map[getOverrideKey(script.id, 'subtitle')] = {
      value: script.subtitle,
      title: `Описание скрипта №${script.slotIndex}`,
      scope: 'tm',
    };
    for (const stage of script.stages || []) {
      map[getOverrideKey(stage.id, 'title')] = {
        value: stage.title,
        title: `${script.title} → Этап ${stage.numberLabel}`,
        scope: 'tm',
      };
      for (const block of stage.blocks || []) {
        map[getOverrideKey(block.id, 'title')] = {
          value: block.title,
          title: `${script.title} → ${stage.title}`,
          scope: 'tm',
        };
        map[getOverrideKey(block.id, 'speechText')] = {
          value: block.speechText,
          title: `${script.title} → ${block.title}`,
          scope: 'tm',
        };
        map[getOverrideKey(block.id, 'tipText')] = {
          value: block.tipText || '',
          title: `${script.title} → Подсказка (${block.title})`,
          scope: 'tm',
        };
      }
    }
    for (const obj of script.objections || []) {
      map[getOverrideKey(obj.id, 'triggerText')] = {
        value: obj.triggerText,
        title: `${script.title} → Возражение`,
        scope: 'tm',
      };
      map[getOverrideKey(obj.id, 'responseText')] = {
        value: obj.responseText,
        title: `${script.title} → Ответ на «${obj.triggerText}»`,
        scope: 'tm',
      };
    }
  }

  for (const offer of layer.competitorOffers || []) {
    const label = `MNP · ${offer.brand} «${offer.tariffName}»`;
    map[getOverrideKey(offer.id, 'tariffName')] = { value: offer.tariffName, title: label, scope: 'mnp' };
    map[getOverrideKey(offer.id, 'pricePerMonth')] = { value: offer.pricePerMonth, title: label, scope: 'mnp' };
    map[getOverrideKey(offer.id, 'minutesText')] = { value: offer.minutesText, title: label, scope: 'mnp' };
    map[getOverrideKey(offer.id, 'gigabytesText')] = { value: offer.gigabytesText, title: label, scope: 'mnp' };
    map[getOverrideKey(offer.id, 'pitfallsText')] = {
      value: offer.pitfallsText,
      title: `${label} (Подводные камни)`,
      scope: 'mnp',
    };
    map[getOverrideKey(offer.id, 'mtsRetentionArgument')] = {
      value: offer.mtsRetentionArgument,
      title: `${label} (Аргумент МТС)`,
      scope: 'mnp',
    };
  }

  return map;
}

function hasPersonalDataOnTarget(personal: KbPersonalLayer, targetId: string): boolean {
  if ((personal.personalImageIdsByTarget[targetId] || []).length > 0) return true;
  for (const key of Object.keys(personal.textOverrides)) {
    if (key.startsWith(`${targetId}::`)) return true;
  }
  return false;
}

/**
 * Применяет пришедший из сетевой папки пакет от ВС/РГ без удаления и без перезаписи текстов/картинок сотрудников.
 */
export function mergeIncomingTeamLayerNonDestructive(
  incoming: KbTeamLayer,
  scopeToMerge: 'all' | 'tm' | 'mnp' = 'all'
): {
  updated: boolean;
  newConflictsCount: number;
  preservedDeletedCount: number;
} {
  const currentTeam = loadKbTeamLayer();
  const personal = loadKbPersonalLayer();

  const shouldMergeTm =
    scopeToMerge === 'all' || scopeToMerge === 'tm'
      ? (incoming.tmRevision || incoming.revision) > (currentTeam.tmRevision || 0) ||
        incoming.updatedAt > currentTeam.updatedAt
      : false;

  const shouldMergeMnp =
    scopeToMerge === 'all' || scopeToMerge === 'mnp'
      ? (incoming.mnpRevision || incoming.revision) > (currentTeam.mnpRevision || 0) ||
        incoming.updatedAt > currentTeam.updatedAt
      : false;

  if (!shouldMergeTm && !shouldMergeMnp) {
    return { updated: false, newConflictsCount: 0, preservedDeletedCount: 0 };
  }

  // 1. Сохраняем точку отката перед применением сетевого обновления
  createKbRollbackSnapshot(
    `Перед обновлением от ${incoming.updatedBy || 'ВС/РГ'} (рев. #${incoming.revision})`
  );

  const oldFields = collectAllTeamTextFields(currentTeam);
  let preservedDeletedCount = 0;

  // 2. Если командный тариф MNP или этап ТМ был удалён ВС/РГ, но у сотрудника на нём есть личные скриншоты или заметки —
  //    переводим его в личный слой сотрудника с пометкой, чтобы ничего не пропало!
  if (shouldMergeMnp) {
    const incomingOfferIds = new Set((incoming.competitorOffers || []).map((o) => o.id));
    for (const oldOffer of currentTeam.competitorOffers || []) {
      if (!incomingOfferIds.has(oldOffer.id) && hasPersonalDataOnTarget(personal, oldOffer.id)) {
        const alreadyInCustom = personal.customCompetitorOffers.some((c) => c.id === oldOffer.id);
        if (!alreadyInCustom) {
          personal.customCompetitorOffers.push({
            ...oldOffer,
            origin: 'personal',
            archivedFromTeam: true,
            pitfallsText:
              personal.textOverrides[getOverrideKey(oldOffer.id, 'pitfallsText')]?.personalValue ||
              oldOffer.pitfallsText,
            mtsRetentionArgument:
              personal.textOverrides[getOverrideKey(oldOffer.id, 'mtsRetentionArgument')]
                ?.personalValue || oldOffer.mtsRetentionArgument,
          });
          preservedDeletedCount++;
        }
      }
    }
  }

  if (shouldMergeTm) {
    for (const oldScript of currentTeam.tmScripts || []) {
      const incScript = (incoming.tmScripts || []).find((s) => s.id === oldScript.id);
      if (!incScript) continue;
      const incStageIds = new Set((incScript.stages || []).map((st) => st.id));
      for (const oldStage of oldScript.stages || []) {
        const stageHasPersonal =
          hasPersonalDataOnTarget(personal, oldStage.id) ||
          (oldStage.blocks || []).some((b) => hasPersonalDataOnTarget(personal, b.id));
        if (!incStageIds.has(oldStage.id) && stageHasPersonal) {
          const list = personal.customStagesByScript[oldScript.id] || [];
          if (!list.some((s) => s.id === oldStage.id)) {
            personal.customStagesByScript[oldScript.id] = [
              ...list,
              {
                ...oldStage,
                origin: 'personal',
                archivedFromTeam: true,
              },
            ];
            preservedDeletedCount++;
          }
        }
      }
    }
  }

  // 3. Собираем обновлённый командный слой (при этом внутри существующих блоков объединяем teamImageIds, чтобы случайно не потерять картинки)
  const nextTeam: KbTeamLayer = {
    ...currentTeam,
    revision: Math.max(currentTeam.revision, incoming.revision || currentTeam.revision + 1),
    tmRevision: shouldMergeTm
      ? Math.max(currentTeam.tmRevision || 1, incoming.tmRevision || incoming.revision || 1)
      : currentTeam.tmRevision,
    mnpRevision: shouldMergeMnp
      ? Math.max(currentTeam.mnpRevision || 1, incoming.mnpRevision || incoming.revision || 1)
      : currentTeam.mnpRevision,
    updatedAt: incoming.updatedAt || Date.now(),
    updatedBy: incoming.updatedBy || 'ВС / РГ',
    updatedRole: incoming.updatedRole || 'Руководитель',
    comment: incoming.comment,
    tmScripts: shouldMergeTm ? incoming.tmScripts : currentTeam.tmScripts,
    competitorOffers: shouldMergeMnp ? incoming.competitorOffers : currentTeam.competitorOffers,
  };

  // 4. Проверяем текстовые правки сотрудника: если сотрудник редактировал поле И ВС/РГ изменил это же поле —
  //    НЕ затираем текст сотрудника, а создаём уведомление о выборе (Добавить ниже / Принять ВС / Оставить свой)
  const newFields = collectAllTeamTextFields(nextTeam);
  let newConflictsCount = 0;

  for (const [overrideKey, overrideObj] of Object.entries(personal.textOverrides)) {
    const newFieldInfo = newFields[overrideKey];
    if (!newFieldInfo) continue;

    if (
      (newFieldInfo.scope === 'tm' && !shouldMergeTm) ||
      (newFieldInfo.scope === 'mnp' && !shouldMergeMnp)
    ) {
      continue;
    }

    const oldFieldInfo = oldFields[overrideKey];
    const incomingText = (newFieldInfo.value || '').trim();
    const oldTeamText = (oldFieldInfo?.value || '').trim();
    const incomingHash = computeFastHash(incomingText);

    // Если новый текст от ВС/РГ совпал с тем, что написал сотрудник — конфликт исчерпан
    if (incomingText === overrideObj.personalValue.trim()) {
      delete personal.textOverrides[overrideKey];
      delete personal.pendingConflicts[overrideKey];
      continue;
    }

    // Если ВС/РГ реально изменил этот текст по сравнению с базовой версией, которую правил сотрудник
    const teamTextChanged =
      incomingHash !== overrideObj.baseTeamHash && incomingText !== oldTeamText;

    if (teamTextChanged) {
      personal.pendingConflicts[overrideKey] = {
        id: `conf_${Date.now()}_${overrideKey}`,
        scope: newFieldInfo.scope,
        targetId: overrideObj.targetId,
        targetTitle: newFieldInfo.title,
        field: overrideObj.field,
        personalValue: overrideObj.personalValue,
        incomingTeamValue: incomingText,
        incomingAuthor: incoming.updatedBy || 'ВС / РГ',
        incomingAt: incoming.updatedAt || Date.now(),
      };
      newConflictsCount++;
    }
  }

  saveKbTeamLayer(nextTeam);
  saveKbPersonalLayer(personal);

  return {
    updated: true,
    newConflictsCount,
    preservedDeletedCount,
  };
}

/**
 * Когда сам ВС / РГ редактирует скрипт или карточку конкурента на своём ПК для последующей отправки всем:
 * его личные текстовые правки и прикреплённые картинки сразу поднимаются в командный слой (TeamLayer).
 */
export function promotePersonalEditsToTeamLayer(
  scope: 'all' | 'tm' | 'mnp',
  authorName: string,
  authorRole: string,
  comment?: string
): KbTeamLayer {
  const team = loadKbTeamLayer();
  const personal = loadKbPersonalLayer();
  const now = Date.now();

  if (scope === 'all' || scope === 'tm') {
    team.tmScripts = team.tmScripts.map((script) => {
      const titleOv = personal.textOverrides[getOverrideKey(script.id, 'title')];
      const subOv = personal.textOverrides[getOverrideKey(script.id, 'subtitle')];

      const mergedStages: TmScriptStage[] = [
        ...script.stages.map((stage) => {
          const stTitleOv = personal.textOverrides[getOverrideKey(stage.id, 'title')];
          const mergedBlocks: TmScriptBlock[] = [
            ...stage.blocks.map((block) => {
              const bTitleOv = personal.textOverrides[getOverrideKey(block.id, 'title')];
              const bSpeechOv = personal.textOverrides[getOverrideKey(block.id, 'speechText')];
              const bTipOv = personal.textOverrides[getOverrideKey(block.id, 'tipText')];
              const pImgs = personal.personalImageIdsByTarget[block.id] || [];
              const combinedImgs = Array.from(new Set([...(block.teamImageIds || []), ...pImgs]));
              delete personal.textOverrides[getOverrideKey(block.id, 'title')];
              delete personal.textOverrides[getOverrideKey(block.id, 'speechText')];
              delete personal.textOverrides[getOverrideKey(block.id, 'tipText')];
              delete personal.personalImageIdsByTarget[block.id];
              return {
                ...block,
                title: bTitleOv ? bTitleOv.personalValue : block.title,
                speechText: bSpeechOv ? bSpeechOv.personalValue : block.speechText,
                tipText: bTipOv ? bTipOv.personalValue : block.tipText,
                teamImageIds: combinedImgs,
                updatedAt: now,
                origin: 'team' as const,
              };
            }),
            ...(personal.customBlocksByStage[stage.id] || []).map((cb) => {
              const pImgs = personal.personalImageIdsByTarget[cb.id] || [];
              delete personal.personalImageIdsByTarget[cb.id];
              return {
                ...cb,
                teamImageIds: Array.from(new Set([...(cb.teamImageIds || []), ...pImgs])),
                origin: 'team' as const,
              };
            }),
          ];
          delete personal.customBlocksByStage[stage.id];
          delete personal.textOverrides[getOverrideKey(stage.id, 'title')];

          return {
            ...stage,
            title: stTitleOv ? stTitleOv.personalValue : stage.title,
            blocks: mergedBlocks,
            origin: 'team' as const,
          };
        }),
        ...(personal.customStagesByScript[script.id] || []).map((cs) => ({
          ...cs,
          origin: 'team' as const,
          archivedFromTeam: false,
        })),
      ];
      delete personal.customStagesByScript[script.id];

      const mergedObjections: TmObjectionItem[] = [
        ...script.objections.map((obj) => {
          const trOv = personal.textOverrides[getOverrideKey(obj.id, 'triggerText')];
          const respOv = personal.textOverrides[getOverrideKey(obj.id, 'responseText')];
          const pImgs = personal.personalImageIdsByTarget[obj.id] || [];
          delete personal.textOverrides[getOverrideKey(obj.id, 'triggerText')];
          delete personal.textOverrides[getOverrideKey(obj.id, 'responseText')];
          delete personal.personalImageIdsByTarget[obj.id];
          return {
            ...obj,
            triggerText: trOv ? trOv.personalValue : obj.triggerText,
            responseText: respOv ? respOv.personalValue : obj.responseText,
            teamImageIds: Array.from(new Set([...(obj.teamImageIds || []), ...pImgs])),
            updatedAt: now,
            origin: 'team' as const,
          };
        }),
        ...(personal.customObjectionsByScript[script.id] || []).map((co) => {
          const pImgs = personal.personalImageIdsByTarget[co.id] || [];
          delete personal.personalImageIdsByTarget[co.id];
          return {
            ...co,
            teamImageIds: Array.from(new Set([...(co.teamImageIds || []), ...pImgs])),
            origin: 'team' as const,
          };
        }),
      ];
      delete personal.customObjectionsByScript[script.id];
      delete personal.textOverrides[getOverrideKey(script.id, 'title')];
      delete personal.textOverrides[getOverrideKey(script.id, 'subtitle')];

      return {
        ...script,
        title: titleOv ? titleOv.personalValue : script.title,
        subtitle: subOv ? subOv.personalValue : script.subtitle,
        stages: mergedStages,
        objections: mergedObjections,
        updatedAt: now,
        updatedBy: authorName,
      };
    });
    team.tmRevision = (team.tmRevision || 1) + 1;
  }

  if (scope === 'all' || scope === 'mnp') {
    const promotedOffers: CompetitorOffer[] = [
      ...team.competitorOffers.map((offer) => {
        const nameOv = personal.textOverrides[getOverrideKey(offer.id, 'tariffName')];
        const priceOv = personal.textOverrides[getOverrideKey(offer.id, 'pricePerMonth')];
        const minOv = personal.textOverrides[getOverrideKey(offer.id, 'minutesText')];
        const gbOv = personal.textOverrides[getOverrideKey(offer.id, 'gigabytesText')];
        const pitOv = personal.textOverrides[getOverrideKey(offer.id, 'pitfallsText')];
        const argOv = personal.textOverrides[getOverrideKey(offer.id, 'mtsRetentionArgument')];
        const pImgs = personal.personalImageIdsByTarget[offer.id] || [];

        delete personal.textOverrides[getOverrideKey(offer.id, 'tariffName')];
        delete personal.textOverrides[getOverrideKey(offer.id, 'pricePerMonth')];
        delete personal.textOverrides[getOverrideKey(offer.id, 'minutesText')];
        delete personal.textOverrides[getOverrideKey(offer.id, 'gigabytesText')];
        delete personal.textOverrides[getOverrideKey(offer.id, 'pitfallsText')];
        delete personal.textOverrides[getOverrideKey(offer.id, 'mtsRetentionArgument')];
        delete personal.personalImageIdsByTarget[offer.id];

        return {
          ...offer,
          tariffName: nameOv ? nameOv.personalValue : offer.tariffName,
          pricePerMonth: priceOv ? priceOv.personalValue : offer.pricePerMonth,
          minutesText: minOv ? minOv.personalValue : offer.minutesText,
          gigabytesText: gbOv ? gbOv.personalValue : offer.gigabytesText,
          pitfallsText: pitOv ? pitOv.personalValue : offer.pitfallsText,
          mtsRetentionArgument: argOv ? argOv.personalValue : offer.mtsRetentionArgument,
          teamImageIds: Array.from(new Set([...(offer.teamImageIds || []), ...pImgs])),
          updatedAt: now,
          updatedBy: authorName,
          origin: 'team' as const,
        };
      }),
      ...personal.customCompetitorOffers.map((co) => {
        const pImgs = personal.personalImageIdsByTarget[co.id] || [];
        delete personal.personalImageIdsByTarget[co.id];
        return {
          ...co,
          teamImageIds: Array.from(new Set([...(co.teamImageIds || []), ...pImgs])),
          updatedAt: now,
          updatedBy: authorName,
          origin: 'team' as const,
          archivedFromTeam: false,
        };
      }),
    ];
    team.competitorOffers = promotedOffers;
    personal.customCompetitorOffers = [];
    team.mnpRevision = (team.mnpRevision || 1) + 1;
  }

  team.revision = (team.revision || 1) + 1;
  team.updatedAt = now;
  team.updatedBy = authorName;
  team.updatedRole = authorRole;
  team.comment = comment;

  saveKbTeamLayer(team);
  saveKbPersonalLayer(personal);
  return team;
}

// ======================== INDEXEDDB И АВТОСЖАТИЕ СКРИНШОТОВ ========================

function openKbImagesDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(KB_IMAGE_IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KB_IMAGE_IDB_STORE)) {
        db.createObjectStore(KB_IMAGE_IDB_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveImageAssetToIdb(asset: KbImageAsset): Promise<void> {
  const db = await openKbImagesDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(KB_IMAGE_IDB_STORE, 'readwrite');
    tx.objectStore(KB_IMAGE_IDB_STORE).put(asset);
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

export async function getImageAssetFromIdb(id: string): Promise<KbImageAsset | null> {
  try {
    const db = await openKbImagesDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(KB_IMAGE_IDB_STORE, 'readonly');
      const req = tx.objectStore(KB_IMAGE_IDB_STORE).get(id);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as KbImageAsset) || null);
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

export async function getAllImageAssetsMapFromIdb(): Promise<Record<string, KbImageAsset>> {
  try {
    const db = await openKbImagesDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(KB_IMAGE_IDB_STORE, 'readonly');
      const req = tx.objectStore(KB_IMAGE_IDB_STORE).getAll();
      req.onsuccess = () => {
        db.close();
        const list = (req.result as KbImageAsset[]) || [];
        const map: Record<string, KbImageAsset> = {};
        for (const item of list) {
          if (item && item.id) map[item.id] = item;
        }
        resolve(map);
      };
      req.onerror = () => {
        db.close();
        resolve({});
      };
    });
  } catch {
    return {};
  }
}

/**
 * Сжимает вставленный из буфера (Ctrl+V) или выбранный файл скриншота до ~90–160 КБ (WebP/JPEG, ширина до 1400px),
 * сохраняя чёткость мелкого текста условий тарифов.
 */
export async function compressAndStoreScreenshot(
  fileOrBlob: Blob,
  origin: 'team' | 'personal' = 'personal',
  authorName?: string,
  caption?: string
): Promise<KbImageAsset> {
  const dataUrlRaw = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Не удалось прочитать изображение'));
    reader.readAsDataURL(fileOrBlob);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Некорректный формат изображения'));
    el.src = dataUrlRaw;
  });

  const MAX_W = 1400;
  const MAX_H = 1400;
  let targetW = img.naturalWidth || img.width || 800;
  let targetH = img.naturalHeight || img.height || 600;

  if (targetW > MAX_W || targetH > MAX_H) {
    const ratio = Math.min(MAX_W / targetW, MAX_H / targetH);
    targetW = Math.round(targetW * ratio);
    targetH = Math.round(targetH * ratio);
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);
  }

  let compressedUrl = canvas.toDataURL('image/webp', 0.84);
  if (!compressedUrl.startsWith('data:image/webp')) {
    compressedUrl = canvas.toDataURL('image/jpeg', 0.84);
  }

  const hash = computeFastHash(compressedUrl);
  const asset: KbImageAsset = {
    id: `img_${hash}`,
    dataUrl: compressedUrl,
    width: targetW,
    height: targetH,
    caption: caption || '',
    origin,
    authorName,
    createdAt: Date.now(),
  };

  await saveImageAssetToIdb(asset);
  return asset;
}

// ======================== СЕТЕВАЯ СИНХРОНИЗАЦИЯ ЧЕРЕЗ ПАПКУ URM ========================

interface ElectronKbBridge {
  urmSyncWrite?: (
    folderPath: string,
    fileName: string,
    content: string
  ) => Promise<{ ok: boolean; filePath?: string; error?: string }>;
  urmSyncReadAll?: (
    folderPath: string
  ) => Promise<{
    ok: boolean;
    files: { fileName: string; content: string; mtimeMs: number }[];
    error?: string;
  }>;
}

function getElectronKbBridge(): ElectronKbBridge | null {
  if (typeof window === 'undefined') return null;
  return ((window as unknown as { electronAPI?: ElectronKbBridge }).electronAPI) || null;
}

function collectReferencedTeamImageIds(layer: KbTeamLayer): string[] {
  const set = new Set<string>();
  for (const s of layer.tmScripts || []) {
    for (const st of s.stages || []) {
      for (const b of st.blocks || []) {
        for (const id of b.teamImageIds || []) set.add(id);
      }
    }
    for (const obj of s.objections || []) {
      for (const id of obj.teamImageIds || []) set.add(id);
    }
  }
  for (const offer of layer.competitorOffers || []) {
    for (const id of offer.teamImageIds || []) set.add(id);
  }
  return Array.from(set);
}

/**
 * Публикация обновлений скриптов ТМ и/или условий конкурентов MNP в общую сетевую папку (для ВС и РГ).
 */
export async function publishKnowledgeBaseToNetworkFolder(
  scope: 'all' | 'tm' | 'mnp',
  authorName: string,
  authorRole: string,
  comment?: string
): Promise<{ ok: boolean; uploadedImages: number; revision: number; error?: string }> {
  try {
    const urmConfig = loadUrmSyncConfig();
    if (!urmConfig.isSupervisorReader) {
      return {
        ok: false,
        uploadedImages: 0,
        revision: 0,
        error: 'Общая публикация базы знаний доступна только руководителям (РГ / ВС)',
      };
    }
    const promotedTeam = promotePersonalEditsToTeamLayer(scope, authorName, authorRole, comment);
    const neededImageIds = collectReferencedTeamImageIds(promotedTeam);
    const localImagesMap = await getAllImageAssetsMapFromIdb();

    const dirHandle = await getDirectoryHandleFromIdb();
    let uploadedImages = 0;

    if (dirHandle) {
      const hWithPerm = dirHandle as unknown as {
        queryPermission?: (opts: { mode: 'readwrite' }) => Promise<PermissionState>;
        requestPermission?: (opts: { mode: 'readwrite' }) => Promise<PermissionState>;
      };
      if (typeof hWithPerm.queryPermission === 'function') {
        const perm = await hWithPerm.queryPermission({ mode: 'readwrite' });
        if (perm !== 'granted' && typeof hWithPerm.requestPermission === 'function') {
          await hWithPerm.requestPermission({ mode: 'readwrite' });
        }
      }

      // 1. Записываем только отсутствующие в папке файлы скриншотов
      for (const imgId of neededImageIds) {
        const asset = localImagesMap[imgId];
        if (!asset) continue;
        const imgFileName = `${SHARED_IMG_PREFIX}${imgId}${SHARED_IMG_EXT}`;
        let alreadyExists = false;
        try {
          await dirHandle.getFileHandle(imgFileName, { create: false });
          alreadyExists = true;
        } catch {
          alreadyExists = false;
        }
        if (!alreadyExists) {
          const fh = await dirHandle.getFileHandle(imgFileName, { create: true });
          const writable = await fh.createWritable();
          await writable.write(JSON.stringify(asset));
          await writable.close();
          uploadedImages++;
        }
      }

      // 2. Атомарно записываем лёгкий манифест базы знаний
      const manifestHandle = await dirHandle.getFileHandle(SHARED_MANIFEST_FILENAME, {
        create: true,
      });
      const writable = await manifestHandle.createWritable();
      await writable.write(JSON.stringify(promotedTeam, null, 2));
      await writable.close();

      return { ok: true, uploadedImages, revision: promotedTeam.revision };
    }

    // Fallback: прямой Electron IPC мост по сетевому пути
    if (hasNativeUrmIpcBridge() && urmConfig.networkFolderPath.trim()) {
      const api = getElectronKbBridge();
      if (!api || !api.urmSyncWrite || !api.urmSyncReadAll) {
        return { ok: false, uploadedImages: 0, revision: promotedTeam.revision, error: 'IPC мост недоступен' };
      }

      const folderPath = urmConfig.networkFolderPath.trim();
      const existingRead = await api.urmSyncReadAll(folderPath);
      const existingNames = new Set((existingRead.files || []).map((f) => f.fileName));

      for (const imgId of neededImageIds) {
        const asset = localImagesMap[imgId];
        if (!asset) continue;
        const imgFileName = `${SHARED_IMG_PREFIX}${imgId}${SHARED_IMG_EXT}`;
        if (!existingNames.has(imgFileName)) {
          const wRes = await api.urmSyncWrite(folderPath, imgFileName, JSON.stringify(asset));
          if (wRes.ok) uploadedImages++;
        }
      }

      const mRes = await api.urmSyncWrite(
        folderPath,
        SHARED_MANIFEST_FILENAME,
        JSON.stringify(promotedTeam, null, 2)
      );
      if (!mRes.ok) {
        return {
          ok: false,
          uploadedImages,
          revision: promotedTeam.revision,
          error: mRes.error || 'Не удалось записать манифест в сетевую папку',
        };
      }

      return { ok: true, uploadedImages, revision: promotedTeam.revision };
    }

    return {
      ok: false,
      uploadedImages: 0,
      revision: promotedTeam.revision,
      error:
        'Сетевая папка ещё не подключена. Откройте «Статистика группы → Настройки» и нажмите «Подключить».',
    };
  } catch (err) {
    return {
      ok: false,
      uploadedImages: 0,
      revision: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Проверка и подхват обновлений скриптов ТМ и условий MNP из общей сетевой папки (выполняется автоматически и по кнопке).
 * Гарантированно НЕ удаляет и НЕ перезаписывает личные тексты и скриншоты сотрудников.
 */
export async function pullKnowledgeBaseFromNetworkFolder(): Promise<{
  ok: boolean;
  updated: boolean;
  downloadedImages: number;
  newConflictsCount: number;
  preservedDeletedCount: number;
  author?: string;
  comment?: string;
  error?: string;
}> {
  try {
    const urmConfig = loadUrmSyncConfig();
    const localImagesMap = await getAllImageAssetsMapFromIdb();
    const dirHandle = await getDirectoryHandleFromIdb();

    let incomingManifest: KbTeamLayer | null = null;
    let downloadedImages = 0;

    if (dirHandle) {
      const hWithPerm = dirHandle as unknown as {
        queryPermission?: (opts: { mode: 'read' }) => Promise<PermissionState>;
      };
      if (typeof hWithPerm.queryPermission === 'function') {
        const perm = await hWithPerm.queryPermission({ mode: 'read' });
        if (perm !== 'granted') {
          return {
            ok: false,
            updated: false,
            downloadedImages: 0,
            newConflictsCount: 0,
            preservedDeletedCount: 0,
            error: 'Требуется подтверждение доступа к сетевой папке',
          };
        }
      }

      try {
        const fh = await dirHandle.getFileHandle(SHARED_MANIFEST_FILENAME, { create: false });
        const file = await fh.getFile();
        const text = await file.text();
        incomingManifest = JSON.parse(text) as KbTeamLayer;
      } catch {
        // Манифеста в папке ещё нет
        return {
          ok: true,
          updated: false,
          downloadedImages: 0,
          newConflictsCount: 0,
          preservedDeletedCount: 0,
        };
      }

      if (incomingManifest) {
        const neededIds = collectReferencedTeamImageIds(incomingManifest);
        for (const imgId of neededIds) {
          if (localImagesMap[imgId]) continue;
          const imgFileName = `${SHARED_IMG_PREFIX}${imgId}${SHARED_IMG_EXT}`;
          try {
            const imgFh = await dirHandle.getFileHandle(imgFileName, { create: false });
            const imgFile = await imgFh.getFile();
            const rawImg = await imgFile.text();
            const parsedAsset = JSON.parse(rawImg) as KbImageAsset;
            if (parsedAsset && parsedAsset.id && parsedAsset.dataUrl) {
              await saveImageAssetToIdb({ ...parsedAsset, origin: 'team' });
              downloadedImages++;
            }
          } catch {
            // картинка могла быть ещё в процессе дозаписи
          }
        }
      }
    } else if (hasNativeUrmIpcBridge() && urmConfig.networkFolderPath.trim()) {
      const api = getElectronKbBridge();
      if (api && api.urmSyncReadAll) {
        const res = await api.urmSyncReadAll(urmConfig.networkFolderPath.trim());
        if (!res.ok) {
          return {
            ok: false,
            updated: false,
            downloadedImages: 0,
            newConflictsCount: 0,
            preservedDeletedCount: 0,
            error: res.error,
          };
        }

        const manifestFile = (res.files || []).find((f) => f.fileName === SHARED_MANIFEST_FILENAME);
        if (!manifestFile) {
          return {
            ok: true,
            updated: false,
            downloadedImages: 0,
            newConflictsCount: 0,
            preservedDeletedCount: 0,
          };
        }

        incomingManifest = JSON.parse(manifestFile.content) as KbTeamLayer;
        const neededIds = collectReferencedTeamImageIds(incomingManifest);

        for (const imgId of neededIds) {
          if (localImagesMap[imgId]) continue;
          const imgFileName = `${SHARED_IMG_PREFIX}${imgId}${SHARED_IMG_EXT}`;
          const foundImg = (res.files || []).find((f) => f.fileName === imgFileName);
          if (foundImg) {
            try {
              const parsedAsset = JSON.parse(foundImg.content) as KbImageAsset;
              if (parsedAsset && parsedAsset.id && parsedAsset.dataUrl) {
                await saveImageAssetToIdb({ ...parsedAsset, origin: 'team' });
                downloadedImages++;
              }
            } catch {
              // ignore malformed
            }
          }
        }
      }
    } else {
      return {
        ok: false,
        updated: false,
        downloadedImages: 0,
        newConflictsCount: 0,
        preservedDeletedCount: 0,
        error: 'Сетевая папка не подключена',
      };
    }

    if (!incomingManifest) {
      return {
        ok: true,
        updated: false,
        downloadedImages: 0,
        newConflictsCount: 0,
        preservedDeletedCount: 0,
      };
    }

    const mergeResult = mergeIncomingTeamLayerNonDestructive(incomingManifest, 'all');
    if (downloadedImages > 0 && !mergeResult.updated) {
      window.dispatchEvent(new CustomEvent('mts-kb-updated'));
    }

    return {
      ok: true,
      updated: mergeResult.updated || downloadedImages > 0,
      downloadedImages,
      newConflictsCount: mergeResult.newConflictsCount,
      preservedDeletedCount: mergeResult.preservedDeletedCount,
      author: incomingManifest.updatedBy,
      comment: incomingManifest.comment,
    };
  } catch (err) {
    return {
      ok: false,
      updated: false,
      downloadedImages: 0,
      newConflictsCount: 0,
      preservedDeletedCount: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// ======================== КЛИЕНТСКИЙ ПАРСЕР WORD (.DOCX) И ТЕКСТОВЫХ СКРИПТОВ ========================

async function inflateRawBuffer(compressed: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(compressed as unknown as BufferSource);
  writer.close();
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.length;
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

async function extractWordDocumentXmlFromDocx(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const decoder = new TextDecoder('utf-8');

  let pos = 0;
  while (pos + 30 <= bytes.length) {
    const sig = view.getUint32(pos, true);
    if (sig !== 0x04034b50) break;

    const compressionMethod = view.getUint16(pos + 8, true);
    const compressedSize = view.getUint32(pos + 18, true);
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);

    const nameBytes = bytes.subarray(pos + 30, pos + 30 + nameLen);
    const entryName = decoder.decode(nameBytes);
    const dataStart = pos + 30 + nameLen + extraLen;
    const dataEnd = dataStart + compressedSize;

    if (entryName === 'word/document.xml') {
      const slice = bytes.subarray(dataStart, dataEnd);
      if (compressionMethod === 0) {
        return decoder.decode(slice);
      } else if (compressionMethod === 8) {
        const inflated = await inflateRawBuffer(slice);
        return decoder.decode(inflated);
      }
    }
    pos = dataEnd;
  }
  throw new Error('Внутри архива .docx не найден файл word/document.xml');
}

/**
 * Разбирает документ Word (.docx) или текстовый файл (.txt) на этапы звонка и возражения для выбранного слота ТМ (1..4).
 */
export async function parseWordFileIntoTmScript(
  file: File,
  slotIndex: number
): Promise<{ title: string; stages: TmScriptStage[]; objections: TmObjectionItem[] }> {
  let lines: { text: string; isHeading: boolean }[] = [];

  if (file.name.toLowerCase().endsWith('.docx')) {
    const buf = await file.arrayBuffer();
    const xmlStr = await extractWordDocumentXmlFromDocx(buf);
    const dom = new DOMParser().parseFromString(xmlStr, 'application/xml');
    const paragraphs = Array.from(dom.getElementsByTagName('w:p'));

    for (const p of paragraphs) {
      const texts = Array.from(p.getElementsByTagName('w:t')).map((t) => t.textContent || '');
      const fullText = texts.join('').trim();
      if (!fullText) continue;

      const pStyle = p.getElementsByTagName('w:pStyle')[0]?.getAttribute('w:val') || '';
      const hasBold = p.getElementsByTagName('w:b').length > 0;
      const isShortHeader =
        fullText.length <= 75 &&
        (hasBold ||
          /^(этап|шаг|раздел|\d+[.)]|приветств|выявлен|презентац|закрыт|возражен)/i.test(
            fullText
          ) ||
          pStyle.toLowerCase().includes('heading'));

      lines.push({ text: fullText, isHeading: isShortHeader });
    }
  } else {
    const rawText = await file.text();
    lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((text) => ({
        text,
        isHeading:
          text.length <= 75 &&
          /^(этап|шаг|раздел|\d+[.)]|приветств|выявлен|презентац|закрыт|возражен)/i.test(text),
      }));
  }

  const cleanFileName = file.name.replace(/\.(docx|doc|txt)$/i, '').trim() || `Скрипт ТМ №${slotIndex}`;
  const stages: TmScriptStage[] = [];
  const objections: TmObjectionItem[] = [];

  let currentStage: TmScriptStage | null = null;
  let inObjectionsMode = false;
  let pendingObjectionTitle: string | null = null;

  for (const item of lines) {
    if (/^(возражени|отработка возражений|работа с возражениями)/i.test(item.text)) {
      inObjectionsMode = true;
      continue;
    }

    if (inObjectionsMode) {
      if (item.isHeading || item.text.length < 65) {
        pendingObjectionTitle = item.text.replace(/^[-•\d.)\s]+/, '');
      } else {
        objections.push({
          id: `tm${slotIndex}_obj_${Date.now()}_${objections.length + 1}`,
          triggerText: pendingObjectionTitle || `Возражение #${objections.length + 1}`,
          responseText: item.text,
          teamImageIds: [],
          updatedAt: Date.now(),
          origin: 'personal',
        });
        pendingObjectionTitle = null;
      }
      continue;
    }

    if (item.isHeading || !currentStage) {
      const stageNum = String(stages.length + 1).padStart(2, '0');
      currentStage = {
        id: `tm${slotIndex}_st_${Date.now()}_${stages.length + 1}`,
        numberLabel: stageNum,
        title: item.isHeading ? item.text.replace(/^\d+[.)\s-]+/, '') : `Этап ${stageNum}`,
        blocks: [],
        origin: 'personal',
      };
      stages.push(currentStage);

      if (!item.isHeading) {
        currentStage.blocks.push({
          id: `tm${slotIndex}_blk_${Date.now()}_1`,
          title: 'Речевой модуль',
          speechText: item.text,
          teamImageIds: [],
          updatedAt: Date.now(),
          origin: 'personal',
        });
      }
    } else {
      currentStage.blocks.push({
        id: `tm${slotIndex}_blk_${Date.now()}_${currentStage.blocks.length + 1}`,
        title:
          currentStage.blocks.length === 0
            ? 'Основная реплика'
            : `Блок #${currentStage.blocks.length + 1}`,
        speechText: item.text,
        teamImageIds: [],
        updatedAt: Date.now(),
        origin: 'personal',
      });
    }
  }

  // Убираем пустые этапы без блоков, перекладывая их заголовок в блок
  const normalizedStages = stages.map((st, idx) => {
    if (st.blocks.length === 0) {
      return {
        ...st,
        numberLabel: String(idx + 1).padStart(2, '0'),
        blocks: [
          {
            id: `tm${slotIndex}_blk_${Date.now()}_auto_${idx}`,
            title: st.title,
            speechText: st.title,
            teamImageIds: [],
            updatedAt: Date.now(),
            origin: 'personal' as const,
          },
        ],
      };
    }
    return {
      ...st,
      numberLabel: String(idx + 1).padStart(2, '0'),
    };
  });

  return {
    title: cleanFileName,
    stages: normalizedStages.length > 0 ? normalizedStages : DEFAULT_TM_SCRIPTS[slotIndex - 1].stages,
    objections,
  };
}
