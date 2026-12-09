import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Bell,
  Mail,
  Copy,
  Check,
  Phone,
  UserCheck,
  TrendingUp,
  Clock,
  RotateCcw,
  RotateCw,
  Star,
  Info,
  Share2,
  ClipboardPaste,
  ArrowRight,
  ArrowUpRight,
  ArrowDownLeft,
  BookOpen,
  Pencil,
  ExternalLink,
  PhoneForwarded,
  ShieldCheck,
  Send,
  Layers,
  Play,
  Pause,
  Users,
  EyeOff,
  Search,
  Download,
  SlidersHorizontal,
  Plus,
  Minus,
} from 'lucide-react';
import { GUIDE_BLOCKS, FEEDBACK_CONTACT, GuideStep } from '../data/guideData';

interface OnboardingGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialBlockIndex?: number;
  initialStepIndex?: number;
}

export const OnboardingGuideModal: React.FC<OnboardingGuideModalProps> = ({
  isOpen,
  onClose,
  initialBlockIndex = 0,
  initialStepIndex = 0,
}) => {
  // Индекс активного блока в стопке (0 = v3.0.0 BETA, 1 = v2.8.0 Передача карт, 2 = Начальный гайд)
  const [activeBlockIndex, setActiveBlockIndex] = useState<number>(initialBlockIndex);
  // Индекс слайда для каждого блока отдельно
  const [slideIndices, setSlideIndices] = useState<Record<number, number>>({
    0: initialStepIndex,
    1: 0,
    2: 0,
  });
  // Индекс блока, который сейчас плавно уезжает влево
  const [leavingBlockIndex, setLeavingBlockIndex] = useState<number | null>(null);

  // Состояние обложки для каждого блока с обложкой (0 = v3.0.0, 1 = v2.8.0)
  const [coverVisibleByBlock, setCoverVisibleByBlock] = useState<Record<number, boolean>>({
    0: true,
    1: true,
  });
  const [coverDragY, setCoverDragY] = useState<number>(0);
  const [isDraggingCover, setIsDraggingCover] = useState<boolean>(false);
  const dragStartYRef = useRef<number | null>(null);
  const [coverImgError, setCoverImgError] = useState<boolean>(false);

  // Состояния интерактивных иллюстраций (Начальный гайд и v2.8.0)
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [activeKpiCard, setActiveKpiCard] = useState<number>(0);
  const [sheet2Expanded, setSheet2Expanded] = useState<boolean>(false);
  const [showReminderTooltip, setShowReminderTooltip] = useState<boolean>(false);
  const [shareSendAnimating, setShareSendAnimating] = useState<boolean>(false);
  const [copiedResultDemo, setCopiedResultDemo] = useState<boolean>(false);
  const [returnedPendingDemo, setReturnedPendingDemo] = useState<boolean>(false);

  // Состояния интерактивных стендов v3.0.0 BETA (Слайды 1–6)
  // Слайд 1: Роли и иерархия
  const [demoRole, setDemoRole] = useState<'expert' | 'vs' | 'rg'>('expert');

  // Слайд 2: Передача контактов под Картой клиента
  const [lanSharePanelOpen, setLanSharePanelOpen] = useState<boolean>(true);
  const [lanSearchQuery, setLanSearchQuery] = useState<string>('');
  const [lanSelectedColleague, setLanSelectedColleague] = useState<string>('irina');
  const [lanFavoriteIds, setLanFavoriteIds] = useState<Record<string, boolean>>({ irina: true });
  const [lanSelectedCardIds, setLanSelectedCardIds] = useState<string[]>(['lead-1']);
  const [lanSendPhase, setLanSendPhase] = useState<'idle' | 'flying' | 'delivered'>('idle');

  // Слайд 3: Статистика группы и личная (вертикальный 3D-веер из 4 таблиц/графиков + антифрод)
  const [statsFanIndex, setStatsFanIndex] = useState<number>(0);
  const [statsDaySortDesc, setStatsDaySortDesc] = useState<boolean>(true);
  const [statsPlanFilter, setStatsPlanFilter] = useState<'all' | 'aggression' | 'target'>('all');
  const [statsNormSegment, setStatsNormSegment] = useState<'all' | 'staff' | 'trainee'>('all');
  const [statsJournalTab, setStatsJournalTab] = useState<'chart' | 'journal'>('chart');
  const [statsChartPeriod, setStatsChartPeriod] = useState<'day' | 'week' | 'month'>('day');
  const [statsActiveHourIdx, setStatsActiveHourIdx] = useState<number>(0);
  const [statsActiveCatIdx, setStatsActiveCatIdx] = useState<number | null>(null);
  const [antifraudTime, setAntifraudTime] = useState<'23:55' | '00:01'>('23:55');

  // Слайд 4: Условия конкурентов (запуск из Капли + реальная панель с круглыми логотипами)
  const [compPanelOpen, setCompPanelOpen] = useState<boolean>(true);
  const [demoCompOperator, setDemoCompOperator] = useState<'megafon' | 'beeline' | 't2' | 'tmobile'>('megafon');
  const [compSharePickerOpen, setCompSharePickerOpen] = useState<boolean>(false);
  const [compSentState, setCompSentState] = useState<boolean>(false);
  const [compDetachedDemo, setCompDetachedDemo] = useState<boolean>(false);

  // Слайд 5: Умная Капля у края экрана (без лишних анимаций, реальные 4 раздела)
  const [pearlExpanded, setPearlExpanded] = useState<boolean>(true);
  const [pearlSelectedTool, setPearlSelectedTool] = useState<'book' | 'kalka' | 'timer' | 'competitors'>('book');

  // Слайд 6: Калька и Таймер Ready в реальном виде
  const [demoKalkaMode, setDemoKalkaMode] = useState<'setup' | 'transparent'>('setup');
  const [demoKalkaCalls, setDemoKalkaCalls] = useState<number>(14);
  const [demoKalkaSaved, setDemoKalkaSaved] = useState<number>(9);
  const [demoKalkaFlash, setDemoKalkaFlash] = useState<'calls' | 'saved' | null>(null);
  const [demoReadyRunning, setDemoReadyRunning] = useState<boolean>(false);
  const [demoReadySeconds, setDemoReadySeconds] = useState<number>(900);

  const currentBlock = GUIDE_BLOCKS[activeBlockIndex] || GUIDE_BLOCKS[0];
  const currentSlideIndex = slideIndices[activeBlockIndex] ?? 0;
  const currentSteps = currentBlock.steps;
  const currentStep = currentSteps[currentSlideIndex] || currentSteps[0];
  const isCurrentCoverVisible = Boolean(
    currentBlock.hasCover && coverVisibleByBlock[activeBlockIndex]
  );

  // При открытии книги всегда начинаем с актуального блока обновлений и показываем обложки
  useEffect(() => {
    if (isOpen) {
      setActiveBlockIndex(initialBlockIndex);
      setSlideIndices({ 0: initialStepIndex, 1: 0, 2: 0 });
      setLeavingBlockIndex(null);
      setCoverVisibleByBlock({ 0: true, 1: true });
      setCoverDragY(0);
      setIsDraggingCover(false);
      setCoverImgError(false);
      setActiveKpiCard(0);
      setShowReminderTooltip(false);
      setShareSendAnimating(false);
      setCopiedResultDemo(false);
      setReturnedPendingDemo(false);
      setDemoRole('expert');
      setLanSharePanelOpen(true);
      setLanSearchQuery('');
      setLanSelectedColleague('irina');
      setLanFavoriteIds({ irina: true });
      setLanSelectedCardIds(['lead-1']);
      setLanSendPhase('idle');
      setStatsFanIndex(0);
      setStatsDaySortDesc(true);
      setStatsPlanFilter('all');
      setStatsNormSegment('all');
      setStatsJournalTab('chart');
      setStatsChartPeriod('day');
      setStatsActiveHourIdx(0);
      setStatsActiveCatIdx(null);
      setAntifraudTime('23:55');
      setCompPanelOpen(true);
      setDemoCompOperator('megafon');
      setCompSharePickerOpen(false);
      setCompSentState(false);
      setCompDetachedDemo(false);
      setPearlExpanded(true);
      setPearlSelectedTool('book');
      setDemoKalkaMode('setup');
      setDemoKalkaCalls(14);
      setDemoKalkaSaved(9);
      setDemoKalkaFlash(null);
      setDemoReadyRunning(false);
      setDemoReadySeconds(900);
    }
  }, [isOpen, initialBlockIndex, initialStepIndex]);

  // Живой отсчёт секунд для интерактивного Таймера Ready на слайде 6
  useEffect(() => {
    if (!isOpen || currentStep?.id !== 'v3-kalka-ready' || !demoReadyRunning) return;
    const timer = window.setInterval(() => {
      setDemoReadySeconds((prev) => (prev > 0 ? prev - 1 : 900));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isOpen, currentStep?.id, demoReadyRunning]);

  // Плавное раскрытие таблицы номеров при переходе на 2 лист Начального гайда
  useEffect(() => {
    if (currentStep?.id === 'numbers-registry') {
      setSheet2Expanded(false);
      const timer = setTimeout(() => {
        setSheet2Expanded(true);
      }, 220);
      return () => clearTimeout(timer);
    } else {
      setSheet2Expanded(false);
    }
  }, [currentStep?.id]);

  // ОДИНАРНАЯ демонстрация анимации ухода карточек на слайде 1 обновления v2.8.0 (срабатывает после поднятия обложки)
  useEffect(() => {
    if (
      !isOpen ||
      currentStep?.id !== 'share-step-1-select' ||
      isCurrentCoverVisible
    ) {
      setShareSendAnimating(false);
      return;
    }
    setShareSendAnimating(false);
    const startTimer = setTimeout(() => {
      setShareSendAnimating(true);
    }, 650);
    const endTimer = setTimeout(() => {
      setShareSendAnimating(false);
    }, 2150);

    return () => {
      clearTimeout(startTimer);
      clearTimeout(endTimer);
    };
  }, [isOpen, currentStep?.id, activeBlockIndex, isCurrentCoverVisible]);

  // Обработка перетаскивания обложки вверх за 3 точки (или по всей обложке)
  const handleCoverPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    dragStartYRef.current = e.clientY;
    setIsDraggingCover(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleCoverPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingCover || dragStartYRef.current === null) return;
    const deltaY = e.clientY - dragStartYRef.current;
    // Позволяем тянуть обложку только вверх (отрицательный deltaY)
    if (deltaY < 0) {
      setCoverDragY(deltaY);
    } else {
      setCoverDragY(0);
    }
  };

  const handleCoverPointerUp = (blockIdx: number, e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingCover) return;
    setIsDraggingCover(false);
    const deltaY =
      dragStartYRef.current !== null ? e.clientY - dragStartYRef.current : 0;
    dragStartYRef.current = null;

    // Если потянули вверх хотя бы на 35px ИЛИ просто кликнули (смещение < 8px) — поднимаем обложку вверх!
    if (deltaY < -35 || Math.abs(deltaY) < 8) {
      setCoverDragY(0);
      setCoverVisibleByBlock((prev) => ({ ...prev, [blockIdx]: false }));
    } else {
      setCoverDragY(0);
    }
  };

  // Переключение между блоками: текущий блок плавно уходит влево, следующий блок выдвигается справа на его место
  const switchToBlock = (targetBlockIdx: number, targetSlideIdx = 0) => {
    if (targetBlockIdx === activeBlockIndex || leavingBlockIndex !== null) return;
    const prevIdx = activeBlockIndex;
    setLeavingBlockIndex(prevIdx);
    setSlideIndices((prev) => ({ ...prev, [targetBlockIdx]: targetSlideIdx }));
    setActiveBlockIndex(targetBlockIdx);

    setTimeout(() => {
      setLeavingBlockIndex(null);
    }, 520);
  };

  // Навигация с клавиатуры
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isCurrentCoverVisible) {
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ') {
          setCoverVisibleByBlock((prev) => ({ ...prev, [activeBlockIndex]: false }));
          return;
        }
      }
      if (e.key === 'ArrowRight') {
        if (currentSlideIndex < currentSteps.length - 1) {
          setSlideIndices((prev) => ({
            ...prev,
            [activeBlockIndex]: (prev[activeBlockIndex] ?? 0) + 1,
          }));
        }
      } else if (e.key === 'ArrowLeft') {
        if (currentSlideIndex > 0) {
          setSlideIndices((prev) => ({
            ...prev,
            [activeBlockIndex]: (prev[activeBlockIndex] ?? 0) - 1,
          }));
        }
      } else if (e.key === 'Escape') {
        handleClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, activeBlockIndex, currentSlideIndex, currentSteps.length, isCurrentCoverVisible]);

  const handleClose = () => {
    try {
      localStorage.setItem('mts_urm_onboarding_completed', 'true');
    } catch {
      // ignore
    }
    onClose();
  };

  if (!isOpen) return null;

  const handleCopyEmail = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(FEEDBACK_CONTACT.email);
    setCopiedEmail(true);
    setTimeout(() => setCopiedEmail(false), 2000);
  };

  const triggerSingleShareAnimation = () => {
    if (shareSendAnimating) return;
    setShareSendAnimating(true);
    setTimeout(() => {
      setShareSendAnimating(false);
    }, 1450);
  };

  const handleTriggerLanSend = () => {
    if (lanSendPhase === 'flying') return;
    setLanSendPhase('flying');
    setTimeout(() => {
      setLanSendPhase('delivered');
    }, 520);
  };

  const formatTimerHms = (totalSec: number) => {
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
  };

  // Отрисовка правой иллюстрации для конкретного шага
  const renderStepVisual = (step: GuideStep) => {
    switch (step.id) {
      // =========================================================================
      // БЛОК v3.0.0 BETA — СЛАЙД 1 из 6: Профиль и единые роли
      // =========================================================================
      case 'v3-roles-hierarchy': {
        const roleMeta = {
          expert: {
            label: 'Эксперт',
            badgeBg: 'bg-slate-100 text-[#1D2023] border-slate-200',
            subgroup: 'ВС: Тарантина Ирина · РГ: Клименко Кирилл',
            perms: [
              { label: 'Личная смена и передача карт', active: true },
              { label: 'Статистика подгруппы и КПЭ', active: false },
              { label: 'Управление ролями и папка УРМ', active: false },
            ],
          },
          vs: {
            label: 'Ведущий специалист',
            badgeBg: 'bg-blue-50 text-[#0077FF] border-blue-200',
            subgroup: 'РГ: Клименко Кирилл · Своя подгруппа (8 эл.)',
            perms: [
              { label: 'Личная смена и передача карт', active: true },
              { label: 'Статистика подгруппы и КПЭ', active: true },
              { label: 'Управление ролями и папка УРМ', active: false },
            ],
          },
          rg: {
            label: 'Руководитель Группы',
            badgeBg: 'bg-[#FFF0F2] text-[#E30613] border-[#E30613]/25',
            subgroup: 'Руководитель группы · Полный доступ УРМ',
            perms: [
              { label: 'Личная смена и передача карт', active: true },
              { label: 'Статистика подгруппы и КПЭ', active: true },
              { label: 'Управление ролями и папка УРМ', active: true },
            ],
          },
        }[demoRole];

        return (
          <div className="w-full h-full flex flex-col items-center justify-center p-2 sm:p-4 select-none">
            <div className="w-full max-w-[430px] flex flex-col gap-3">
              {/* Мини-карточка профиля сотрудника */}
              <div className="bg-white rounded-2xl p-4 border border-[#EBECEF] shadow-md">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-2xl bg-[#1D2023] text-white text-sm font-bold flex items-center justify-center shrink-0">
                      КК
                    </div>
                    <div className="min-w-0">
                      <div className="text-[15px] font-bold text-[#1D2023] leading-snug">
                        Кирилл Клименко
                      </div>
                      <div className="text-xs text-[#626C77] font-medium mt-0.5 tabular-nums">
                        Логин: kiklimenko
                      </div>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold shrink-0 transition-colors ${roleMeta.badgeBg}`}
                  >
                    {roleMeta.label}
                  </span>
                </div>

                <div className="mt-3 pt-3 border-t border-[#F1F3F5] flex items-center gap-2 text-xs text-[#626C77]">
                  <Users className="w-3.5 h-3.5 text-[#1D2023] shrink-0" />
                  <span className="font-medium text-[#1D2023]">{roleMeta.subgroup}</span>
                </div>

                {/* Кликабельный переключатель роли */}
                <div className="mt-3.5 p-1 rounded-xl bg-[#F4F5F7] border border-[#EBECEF] grid grid-cols-3 gap-1">
                  {(
                    [
                      { id: 'expert', label: 'Эксперт' },
                      { id: 'vs', label: 'ВС' },
                      { id: 'rg', label: 'РГ' },
                    ] as const
                  ).map((item) => {
                    const isActive = demoRole === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setDemoRole(item.id)}
                        className={`h-8 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          isActive
                            ? 'bg-white text-[#1D2023] shadow-xs'
                            : 'text-[#626C77] hover:text-[#1D2023]'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Индикатор доступных прав */}
              <div className="bg-white rounded-2xl p-3.5 border border-[#EBECEF] shadow-xs space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#626C77]">
                  Доступные разделы роли
                </div>
                <div className="space-y-1.5">
                  {roleMeta.perms.map((perm) => (
                    <div
                      key={perm.label}
                      className="flex items-center justify-between text-xs py-1 px-2.5 rounded-xl bg-[#F8FAFC] border border-[#F1F3F5]"
                    >
                      <span className={perm.active ? 'font-semibold text-[#1D2023]' : 'text-[#8C95A0]'}>
                        {perm.label}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          perm.active
                            ? 'bg-[#DCFCE7] text-[#166534]'
                            : 'bg-[#F1F5F9] text-[#64748B]'
                        }`}
                      >
                        {perm.active ? 'Доступно' : 'Скрыто'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        );
      }

      // =========================================================================
      // БЛОК v3.0.0 BETA — СЛАЙД 2 из 6: Обмен данными по локальной сети
      // =========================================================================
      // =========================================================================
      // БЛОК v3.0.0 BETA — СЛАЙД 2 из 6: Передача контактов (под Картой клиента)
      // =========================================================================
      case 'v3-lan-share': {
        const colleagues = [
          { id: 'irina', name: 'Тарантина Ирина', login: 'taranir', role: 'ВС' },
          { id: 'artem', name: 'Соколов Артём', login: 'asokolov', role: 'Эксперт' },
          { id: 'anna', name: 'Волкова Анна', login: 'avolkova', role: 'Эксперт' },
        ];
        const filteredColleagues = colleagues
          .filter((c) => {
            const q = lanSearchQuery.trim().toLowerCase();
            if (!q) return true;
            return c.name.toLowerCase().includes(q) || c.login.toLowerCase().includes(q);
          })
          .sort((a, b) => Number(Boolean(lanFavoriteIds[b.id])) - Number(Boolean(lanFavoriteIds[a.id])));

        const favoriteColleagues = colleagues.filter((c) => lanFavoriteIds[c.id]);
        const activeColleague =
          colleagues.find((c) => c.id === lanSelectedColleague) || colleagues[0];

        const miniLeads = [
          { id: 'lead-1', phone: '+7 (999) 412-08-19', city: 'Москва', timer: '24:15' },
          { id: 'lead-2', phone: '+7 (916) 805-31-44', city: 'Самара', timer: '48:00' },
        ];

        return (
          <div className="w-full h-full flex flex-col items-center justify-center p-2 sm:p-3.5 select-none">
            <div className="w-full max-w-[460px] flex flex-col gap-2">
              {/* Контекст сверху: компактный нижний край «Карты клиента» */}
              <div className="bg-white rounded-2xl px-3.5 py-2 border border-[#EBECEF] shadow-2xs flex items-center justify-between gap-2 opacity-90">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[11px] font-bold text-[#1D2023]">Карта клиента</span>
                  <span className="text-[10.5px] text-[#626C77] tabular-nums truncate">
                    +7 (926) 510-22-18 · Москва
                  </span>
                </div>
                <span className="h-6 px-3 rounded-full bg-[#FF0023] text-white text-[10px] font-bold uppercase tracking-wide flex items-center shrink-0">
                  Записать
                </span>
              </div>

              {/* Сразу под Картой клиента: реальная панель ClientQueue с иконкой «Поделиться» */}
              <div className="bg-white rounded-2xl p-2.5 border border-[#EBECEF] shadow-md space-y-2">
                {/* Строка табов + кнопка-иконка Поделиться + Поиск */}
                <div className="flex items-center justify-between gap-1.5">
                  <div className="inline-flex p-0.5 bg-[#F4F5F7] rounded-xl gap-0.5 border border-[#EBECEF] overflow-hidden">
                    <span className="px-2 py-1 rounded-lg bg-white text-[#1D2023] text-[10.5px] font-semibold shadow-2xs">
                      Все
                    </span>
                    <span className="px-2 py-1 rounded-lg text-[#E30613] text-[10.5px] font-semibold">
                      Пора звонить
                    </span>
                    <span className="px-2 py-1 rounded-lg text-[#626C77] text-[10.5px] font-semibold hidden sm:inline">
                      По времени
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setLanSharePanelOpen((prev) => !prev)}
                      title="Открыть или скрыть панель передачи контактов"
                      className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                        lanSharePanelOpen
                          ? 'bg-[#E5E7EB] text-[#1D2023] ring-1 ring-[#0077FF]/40'
                          : 'bg-[#F1F3F5] hover:bg-[#E5E7EB] text-[#626C77]'
                      }`}
                    >
                      <Share2 className="w-3.5 h-3.5" />
                    </button>
                    <div className="h-7 w-24 sm:w-28 px-2 rounded-lg border border-[#D5D8DD] bg-white flex items-center text-[10px] text-[#8C95A0] truncate">
                      Поиск...
                    </div>
                  </div>
                </div>

                {/* Выпадающий блок под панелью вкладок (ровно как в ClientQueue.tsx) */}
                {lanSharePanelOpen && (
                  <div className="pt-2 border-t border-[#E2E8F0] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setLanSelectedCardIds((prev) =>
                              prev.length === miniLeads.length ? [] : miniLeads.map((l) => l.id)
                            )
                          }
                          className="h-7 px-2.5 rounded-lg bg-white hover:bg-[#F8FAFC] text-[10.5px] font-semibold text-[#0F172A] border border-[#E2E8F0] cursor-pointer"
                        >
                          {lanSelectedCardIds.length === miniLeads.length
                            ? 'Снять выделение'
                            : 'Выбрать все'}
                        </button>
                        <span className="text-[10.5px] font-semibold text-[#1D2023] px-2 py-0.5 rounded-lg bg-[#F4F5F7] truncate max-w-[140px]">
                          {activeColleague.name}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 ml-auto">
                        <span className="h-7 px-2 rounded-lg bg-white text-[#0F172A] text-[10px] font-semibold border border-[#E2E8F0] inline-flex items-center gap-1">
                          <Copy className="w-3 h-3 text-[#64748B]" />
                          <span className="hidden sm:inline">Ссылка</span>
                        </span>
                        <button
                          type="button"
                          disabled={lanSelectedCardIds.length === 0 || lanSendPhase === 'flying'}
                          onClick={handleTriggerLanSend}
                          className="h-7 px-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-45 text-white text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <Send className="w-3 h-3" />
                          <span>
                            {lanSendPhase === 'flying' ? 'Отправка...' : 'Отправить по сети'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* Блок NetworkRecipientPicker */}
                    <div className="p-2 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-1.5">
                      <div className="relative">
                        <Search className="w-3 h-3 text-[#8C95A0] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={lanSearchQuery}
                          onChange={(e) => setLanSearchQuery(e.target.value)}
                          placeholder="Поиск по имени или логину..."
                          className="w-full h-7 pl-7 pr-2 rounded-lg bg-white border border-[#EBECEF] text-[11px] text-[#1D2023] placeholder:text-[#8C95A0] focus:outline-none focus:border-[#0077FF]"
                        />
                      </div>

                      {favoriteColleagues.length > 0 && (
                        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#626C77] shrink-0">
                            <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                            <span>Избранные:</span>
                          </span>
                          {favoriteColleagues.map((fav) => (
                            <button
                              key={`fav-${fav.id}`}
                              type="button"
                              onClick={() => {
                                setLanSelectedColleague(fav.id);
                                if (lanSendPhase === 'delivered') setLanSendPhase('idle');
                              }}
                              className={`h-5 px-2 rounded text-[10px] font-semibold shrink-0 cursor-pointer ${
                                lanSelectedColleague === fav.id
                                  ? 'bg-[#0077FF]/10 text-[#1D2023] ring-1 ring-[#0077FF]/40'
                                  : 'bg-white text-[#1D2023] border border-[#E2E8F0]'
                              }`}
                            >
                              {fav.name}
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="space-y-1 max-h-[82px] overflow-y-auto pr-0.5">
                        {filteredColleagues.map((col) => {
                          const isSelected = col.id === lanSelectedColleague;
                          const isFav = Boolean(lanFavoriteIds[col.id]);
                          return (
                            <div
                              key={col.id}
                              onClick={() => {
                                setLanSelectedColleague(col.id);
                                if (lanSendPhase === 'delivered') setLanSendPhase('idle');
                              }}
                              className={`rounded-lg px-2 py-1 flex items-center justify-between gap-2 text-[11px] cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-[#0077FF]/[0.08] ring-1 ring-inset ring-[#0077FF]/40 text-[#1D2023]'
                                  : 'hover:bg-white text-[#1D2023]'
                              }`}
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="font-semibold truncate">{col.name}</span>
                                <span className="text-[9.5px] text-[#626C77] px-1.5 py-0.2 rounded bg-white border border-[#E2E8F0]">
                                  {col.role}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setLanFavoriteIds((prev) => ({
                                    ...prev,
                                    [col.id]: !prev[col.id],
                                  }));
                                }}
                                className="w-5 h-5 rounded flex items-center justify-center hover:bg-white cursor-pointer"
                              >
                                <Star
                                  className={`w-3 h-3 ${
                                    isFav ? 'text-amber-500 fill-amber-400' : 'text-[#8C95A0]'
                                  }`}
                                />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Карточки контактов ниже очереди с реальными чекбоксами выбора */}
              {lanSendPhase === 'delivered' ? (
                <div className="bg-[#DCFCE7] border border-emerald-200 rounded-2xl px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-[#166534]">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      Передано {lanSelectedCardIds.length} шт. для {activeColleague.name}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setLanSendPhase('idle')}
                    className="underline cursor-pointer"
                  >
                    Сброс
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {miniLeads.map((lead) => {
                    const checked = lanSelectedCardIds.includes(lead.id);
                    return (
                      <div
                        key={lead.id}
                        onClick={() =>
                          setLanSelectedCardIds((prev) =>
                            prev.includes(lead.id)
                              ? prev.filter((id) => id !== lead.id)
                              : [...prev, lead.id]
                          )
                        }
                        className={`bg-white rounded-xl px-3 py-1.5 border shadow-2xs flex items-center justify-between gap-2 cursor-pointer transition-all duration-300 ${
                          lanSendPhase === 'flying' && checked
                            ? 'translate-x-10 opacity-0'
                            : 'translate-x-0 opacity-100'
                        } ${checked ? 'border-[#0077FF]/40' : 'border-[#EBECEF]'}`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                              checked
                                ? 'bg-[#1D2023] text-white'
                                : 'bg-white border border-[#C8CDD5]'
                            }`}
                          >
                            {checked && <Check className="w-2.5 h-2.5 stroke-[2.5]" />}
                          </span>
                          <span className="text-[11.5px] font-medium text-[#1D2023] tabular-nums">
                            {lead.phone}
                          </span>
                          <span className="text-[10.5px] text-[#626C77]">{lead.city}</span>
                        </div>
                        <span className="px-2 py-0.5 rounded-lg bg-[#F4F5F7] text-[#1D2023] text-[10px] font-bold tabular-nums">
                          {lead.timer}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );
      }

      // =========================================================================
      // БЛОК v3.0.0 BETA — СЛАЙД 3 из 6: Вертикальный раскрывающийся веер статистики и графиков
      // =========================================================================
      case 'v3-group-antifraud': {
        const dayRowsBase = [
          { name: 'Усманова Лилия', role: 'Штат', proc: 55, saved: 42, conv: 76.4, refusals: 10, ready: '06:51:42', cls: 'bg-[#4472C4] text-white' },
          { name: 'Алиуллин Рустам', role: 'Штат', proc: 46, saved: 30, conv: 65.2, refusals: 16, ready: '05:56:56', cls: 'bg-[#4472C4] text-white' },
          { name: 'Данькин Алексей', role: 'Штат', proc: 57, saved: 28, conv: 49.1, refusals: 29, ready: '06:33:55', cls: 'bg-[#B7E4C7] text-[#0F5132]' },
          { name: 'Полянская Полина', role: 'Стажёр', proc: 50, saved: 21, conv: 42.0, refusals: 29, ready: '05:49:10', cls: 'bg-[#FFE699] text-[#664D03]' },
          { name: 'Антонова Екатерина', role: 'Штат', proc: 54, saved: 17, conv: 31.5, refusals: 37, ready: '06:21:14', cls: 'bg-[#F8BBC4] text-[#7A1424]' },
        ];
        const dayRows = [...dayRowsBase].sort((a, b) =>
          statsDaySortDesc ? b.conv - a.conv : a.conv - b.conv
        );

        const planRowsBase = [
          { name: 'Алиуллин Рустам', role: 'Штат', saved: 178, planPct: 80, convPct: 71, level: 'Агрессия', lvlKey: 'aggression', cls: 'bg-[#4472C4] text-white' },
          { name: 'Усманова Лилия', role: 'Штат', saved: 318, planPct: 147, convPct: 62, level: 'Агрессия', lvlKey: 'aggression', cls: 'bg-[#4472C4] text-white' },
          { name: 'Данькин Алексей', role: 'Штат', saved: 518, planPct: 107, convPct: 50, level: 'Цель', lvlKey: 'target', cls: 'bg-[#B7E4C7] text-[#0F5132]' },
          { name: 'Архиреев Станислав', role: 'Штат', saved: 266, planPct: 68, convPct: 42, level: 'Допуск', lvlKey: 'tolerance', cls: 'bg-[#FFE699] text-[#664D03]' },
          { name: 'Антонова Екатерина', role: 'Штат', saved: 202, planPct: 42, convPct: 33, level: 'Ниже цели', lvlKey: 'below', cls: 'bg-[#F8BBC4] text-[#7A1424]' },
        ];
        const planRows =
          statsPlanFilter === 'all'
            ? planRowsBase
            : planRowsBase.filter((r) => r.lvlKey === statsPlanFilter);

        const normRowsBase = [
          { name: 'Алиуллин Рустам', isTrainee: false, p82: 182, p100: 222 },
          { name: 'Антонова Екатерина', isTrainee: false, p82: 394, p100: 480 },
          { name: 'Десятникова Вера', isTrainee: true, p82: 180, p100: 220 },
          { name: 'Новоторженцев Даниил', isTrainee: true, p82: 194, p100: 236 },
          { name: 'Клименко Кирилл', isTrainee: false, p82: 345, p100: 421 },
        ];
        const normRows =
          statsNormSegment === 'all'
            ? normRowsBase
            : normRowsBase.filter((r) =>
                statsNormSegment === 'trainee' ? r.isTrainee : !r.isTrainee
              );

        const isNightMasked = antifraudTime === '00:01';

        const hourStatsByPeriod = {
          day: [
            { label: '08-10', calls: 7, conv: '71%', mnp: 0, cb: 2, auto: 3, unreach: 0, ref: 2 },
            { label: '10-12', calls: 0, conv: '0%', mnp: 0, cb: 0, auto: 0, unreach: 0, ref: 0 },
            { label: '14-16', calls: 0, conv: '0%', mnp: 0, cb: 0, auto: 0, unreach: 0, ref: 0 },
            { label: '18-20', calls: 1, conv: '100%', mnp: 1, cb: 0, auto: 0, unreach: 0, ref: 0 },
            { label: '20+', calls: 2, conv: '50%', mnp: 1, cb: 0, auto: 0, unreach: 1, ref: 0 },
          ],
          week: [
            { label: 'Пн', calls: 14, conv: '57%', mnp: 3, cb: 3, auto: 2, unreach: 2, ref: 4 },
            { label: 'Вт', calls: 18, conv: '66%', mnp: 5, cb: 4, auto: 3, unreach: 1, ref: 5 },
            { label: 'Ср', calls: 11, conv: '64%', mnp: 4, cb: 2, auto: 1, unreach: 1, ref: 3 },
            { label: 'Чт', calls: 16, conv: '69%', mnp: 6, cb: 3, auto: 2, unreach: 2, ref: 3 },
            { label: 'Пт', calls: 10, conv: '70%', mnp: 2, cb: 2, auto: 3, unreach: 1, ref: 2 },
          ],
          month: [
            { label: '1 нед', calls: 64, conv: '61%', mnp: 18, cb: 14, auto: 7, unreach: 9, ref: 16 },
            { label: '2 нед', calls: 78, conv: '65%', mnp: 24, cb: 16, auto: 11, unreach: 8, ref: 19 },
            { label: '3 нед', calls: 72, conv: '68%', mnp: 22, cb: 17, auto: 10, unreach: 7, ref: 16 },
            { label: '4 нед', calls: 81, conv: '72%', mnp: 29, cb: 19, auto: 10, unreach: 6, ref: 17 },
          ],
        }[statsChartPeriod];

        const activeHourBar = hourStatsByPeriod[statsActiveHourIdx] || hourStatsByPeriod[0];

        const categorySummary = [
          { name: 'MNP сразу', count: 2, pct: '20%', color: '#00B956' },
          { name: 'По времени', count: 2, pct: '20%', color: '#0077FF' },
          { name: 'Авто', count: 3, pct: '30%', color: '#6366F1' },
          { name: 'Недозвон', count: 1, pct: '10%', color: '#F59E0B' },
          { name: 'Отказ', count: 2, pct: '20%', color: '#E30613' },
        ];

        const fanCards = [
          {
            id: 'daily',
            title: 'Сводка смены · 09.12.2026',
            subtitle: 'Таблица показателей дня по каждому сотруднику и общее время в статусе Реди',
            tag: 'Таблица 1',
          },
          {
            id: 'group-plan',
            title: 'Выполнение плана по группе',
            subtitle: 'Месячный процент плана, конверсия и уровень KPI: Допуск, Цель и Агрессия',
            tag: 'Таблица 2',
          },
          {
            id: 'norms',
            title: 'Целевые нормы 82% и 100%',
            subtitle: 'Индивидуальные ориентиры сохранений отдельно для штата и стажёров',
            tag: 'Таблица 3',
          },
          {
            id: 'journal-chart',
            title: 'Журнал звонков, График и Антифрод',
            subtitle: 'Живой график динамики звонков и ночная маскировка данных с 00:00 МСК',
            tag: 'График + Лог',
          },
        ];

        return (
          <div className="w-full h-full flex flex-col items-center justify-center p-2 sm:p-3.5 select-none">
            <div
              className="relative w-full max-w-[465px] h-[380px] overflow-hidden"
              style={{ perspective: '1200px' }}
            >
              {fanCards.map((card, idx) => {
                const isActive = statsFanIndex === idx;
                const yPos =
                  idx < statsFanIndex
                    ? idx * 38
                    : isActive
                    ? idx * 38 + 2
                    : idx * 38 + 224;
                const scaleVal = isActive
                  ? 1
                  : 1 - Math.min(3, Math.abs(idx - statsFanIndex)) * 0.025;
                const rotX = idx < statsFanIndex ? 4 : isActive ? 0 : -3;
                const transZ = isActive ? 22 : -Math.abs(idx - statsFanIndex) * 14;
                const zIdx = isActive ? 40 : idx < statsFanIndex ? 10 + idx : 16 + idx;

                return (
                  <div
                    key={card.id}
                    onClick={() => setStatsFanIndex(idx)}
                    style={{
                      top: 0,
                      transform: `translate3d(0px, ${yPos}px, ${transZ}px) scale(${scaleVal}) rotateX(${rotX}deg)`,
                      zIndex: zIdx,
                      transformStyle: 'preserve-3d',
                    }}
                    className={`absolute left-0 right-0 bg-white rounded-2xl border transition-all duration-300 ease-out overflow-hidden ${
                      isActive
                        ? 'border-[#CBD5E1] shadow-[0_18px_36px_-10px_rgba(15,23,42,0.22)] cursor-default'
                        : 'border-[#E2E8F0] shadow-sm hover:border-[#94A3B8] cursor-pointer'
                    }`}
                  >
                    {/* Шапка карты (всегда видна у всех 4 карт веера) */}
                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        setStatsFanIndex(idx);
                      }}
                      className={`px-3 py-2 flex items-center justify-between gap-2 border-b cursor-pointer ${
                        isActive
                          ? 'bg-[#F8FAFC] border-[#E2E8F0]'
                          : 'bg-white border-[#F1F5F9] hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11.5px] font-bold text-[#1D2023] truncate">
                            {card.title}
                          </span>
                          <span className="px-1.5 py-0.2 rounded bg-[#F1F5F9] text-[9.5px] font-bold text-[#475569] shrink-0">
                            {card.tag}
                          </span>
                        </div>
                        {isActive && (
                          <div className="text-[10px] text-[#64748B] truncate mt-0.5">
                            {card.subtitle}
                          </div>
                        )}
                      </div>
                      <ChevronRight
                        className={`w-3.5 h-3.5 text-[#64748B] shrink-0 transition-transform ${
                          isActive ? 'rotate-90 text-[#1D2023]' : ''
                        }`}
                      />
                    </div>

                    {/* Тело активной карты (высота ~212px под шапкой) */}
                    <div className="p-2.5 h-[206px] flex flex-col justify-between bg-white">
                      {idx === 0 && (
                        <>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-[10px] font-semibold text-[#64748B]">
                              Смена 09.12.2026 • Нажмите на «Конверсия» для сортировки
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setStatsDaySortDesc((prev) => !prev);
                              }}
                              className="px-2 py-0.5 rounded bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[10px] font-bold text-[#0F172A] cursor-pointer"
                            >
                              Конв. {statsDaySortDesc ? '↓' : '↑'}
                            </button>
                          </div>

                          <div className="border border-[#E2E8F0] rounded-xl overflow-hidden text-[10px] tabular-nums">
                            <div className="grid grid-cols-12 bg-[#F8FAFC] border-b border-[#E2E8F0] font-bold text-[#475569] px-2 py-1">
                              <span className="col-span-5">Сотрудник</span>
                              <span className="col-span-1 text-right">Обр</span>
                              <span className="col-span-1 text-right">Сох</span>
                              <span className="col-span-2 text-center">Конв</span>
                              <span className="col-span-1 text-right">Отк</span>
                              <span className="col-span-2 text-right">Реди</span>
                            </div>
                            <div className="divide-y divide-[#F1F5F9]">
                              {dayRows.map((row) => (
                                <div
                                  key={row.name}
                                  className="grid grid-cols-12 items-center px-2 py-1 text-[#0F172A]"
                                >
                                  <span className="col-span-5 truncate font-medium flex items-center gap-1">
                                    <span className="truncate">{row.name}</span>
                                    {row.role === 'Стажёр' && (
                                      <span className="text-[8.5px] text-[#64748B] shrink-0">
                                        Стажёр
                                      </span>
                                    )}
                                  </span>
                                  <span className="col-span-1 text-right">{row.proc}</span>
                                  <span className="col-span-1 text-right font-semibold">
                                    {row.saved}
                                  </span>
                                  <span className="col-span-2 px-1">
                                    <span
                                      className={`block text-center rounded py-0.5 font-bold ${row.cls}`}
                                    >
                                      {row.conv.toFixed(1).replace('.', ',')}%
                                    </span>
                                  </span>
                                  <span className="col-span-1 text-right">{row.refusals}</span>
                                  <span className="col-span-2 text-right text-[#475569]">
                                    {row.ready}
                                  </span>
                                </div>
                              ))}
                            </div>
                            <div className="grid grid-cols-12 items-center px-2 py-1 bg-[#1D2023] text-white font-bold">
                              <span className="col-span-5">Итого</span>
                              <span className="col-span-1 text-right">936</span>
                              <span className="col-span-1 text-right">422</span>
                              <span className="col-span-2 text-center">45,1%</span>
                              <span className="col-span-1 text-right">60,5</span>
                              <span className="col-span-2 text-right">113:40:00</span>
                            </div>
                          </div>
                        </>
                      )}

                      {idx === 1 && (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
                            <div className="flex items-center gap-1 text-[9.5px] font-bold">
                              <span className="px-1.5 py-0.5 rounded-full bg-[#FFF7ED] text-[#9A3412]">
                                • Доп 72,2%
                              </span>
                              <span className="px-1.5 py-0.5 rounded-full bg-[#ECFDF5] text-[#065F46]">
                                • Цель 55,6%
                              </span>
                              <span className="px-1.5 py-0.5 rounded-full bg-[#EFF6FF] text-[#1D4ED8]">
                                • Агр 27,8%
                              </span>
                            </div>
                            <div className="inline-flex bg-[#F1F5F9] rounded-lg p-0.5 gap-0.5 text-[9.5px] font-bold">
                              {(
                                [
                                  { id: 'all', label: 'Все' },
                                  { id: 'aggression', label: 'Агрессия' },
                                  { id: 'target', label: 'Цель' },
                                ] as const
                              ).map((f) => (
                                <button
                                  key={f.id}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setStatsPlanFilter(f.id);
                                  }}
                                  className={`px-1.5 py-0.5 rounded cursor-pointer ${
                                    statsPlanFilter === f.id
                                      ? 'bg-white text-[#0F172A] shadow-2xs'
                                      : 'text-[#64748B]'
                                  }`}
                                >
                                  {f.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="border border-[#E2E8F0] rounded-xl overflow-hidden text-[10px] tabular-nums">
                            <div className="grid grid-cols-12 bg-[#F8FAFC] border-b border-[#E2E8F0] font-bold text-[#475569] px-2 py-1">
                              <span className="col-span-5">Сотрудник</span>
                              <span className="col-span-2 text-right">Сохр.</span>
                              <span className="col-span-2 text-center">План</span>
                              <span className="col-span-1 text-center">Конв</span>
                              <span className="col-span-2 text-center">Уровень</span>
                            </div>
                            <div className="divide-y divide-[#F1F5F9]">
                              {planRows.map((row) => (
                                <div
                                  key={row.name}
                                  className="grid grid-cols-12 items-center px-2 py-1 text-[#0F172A]"
                                >
                                  <span className="col-span-5 truncate font-medium">
                                    {row.name}
                                  </span>
                                  <span className="col-span-2 text-right font-semibold">
                                    {row.saved}
                                  </span>
                                  <span className="col-span-2 text-center font-bold">
                                    {row.planPct}%
                                  </span>
                                  <span className="col-span-1 text-center font-bold">
                                    {row.convPct}%
                                  </span>
                                  <span className="col-span-2 pl-1">
                                    <span
                                      className={`block text-center rounded py-0.5 text-[9.5px] font-bold ${row.cls}`}
                                    >
                                      {row.level}
                                    </span>
                                  </span>
                                </div>
                              ))}
                            </div>
                            <div className="grid grid-cols-12 items-center px-2 py-1 bg-[#F8FAFC] border-t border-[#E2E8F0] font-bold text-[#0F172A]">
                              <span className="col-span-5">Итого</span>
                              <span className="col-span-2 text-right">5500</span>
                              <span className="col-span-2 text-center">85%</span>
                              <span className="col-span-1 text-center">45%</span>
                              <span className="col-span-2 text-center">Цель</span>
                            </div>
                          </div>
                        </>
                      )}

                      {idx === 2 && (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
                            <div className="text-[9.5px] font-semibold text-[#475569] tabular-nums">
                              Штат: Доп 40% · Цель 44% · Агр 52%
                            </div>
                            <div className="inline-flex bg-[#F1F5F9] rounded-lg p-0.5 gap-0.5 text-[9.5px] font-bold">
                              {(
                                [
                                  { id: 'all', label: 'Все' },
                                  { id: 'staff', label: 'Штат' },
                                  { id: 'trainee', label: 'Стажёры' },
                                ] as const
                              ).map((seg) => (
                                <button
                                  key={seg.id}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setStatsNormSegment(seg.id);
                                  }}
                                  className={`px-1.5 py-0.5 rounded cursor-pointer ${
                                    statsNormSegment === seg.id
                                      ? 'bg-white text-[#0F172A] shadow-2xs'
                                      : 'text-[#64748B]'
                                  }`}
                                >
                                  {seg.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="border border-[#E2E8F0] rounded-xl overflow-hidden text-[10px] tabular-nums">
                            <div className="grid grid-cols-12 bg-[#F8FAFC] border-b border-[#E2E8F0] font-bold text-[#475569] px-2 py-1">
                              <span className="col-span-6">Сотрудник</span>
                              <span className="col-span-3 text-center">82%</span>
                              <span className="col-span-3 text-center">100%</span>
                            </div>
                            <div className="divide-y divide-[#F1F5F9]">
                              {normRows.map((row) => (
                                <div
                                  key={row.name}
                                  className="grid grid-cols-12 items-center px-2 py-1 text-[#0F172A]"
                                >
                                  <span className="col-span-6 truncate font-medium flex items-center gap-1">
                                    <span className="truncate">{row.name}</span>
                                    {row.isTrainee && (
                                      <span className="text-[8.5px] text-[#64748B] shrink-0">
                                        Стажёр
                                      </span>
                                    )}
                                  </span>
                                  <span className="col-span-3 text-center bg-[#FFE699] text-[#664D03] font-bold py-0.5 rounded-l">
                                    {row.p82}
                                  </span>
                                  <span className="col-span-3 text-center bg-[#B7E4C7] text-[#0F5132] font-bold py-0.5 rounded-r">
                                    {row.p100}
                                  </span>
                                </div>
                              ))}
                            </div>
                            <div className="grid grid-cols-12 items-center px-2 py-1 bg-[#F8FAFC] border-t border-[#E2E8F0] font-bold text-[#0F172A]">
                              <span className="col-span-6">Итого</span>
                              <span className="col-span-3 text-center">5332</span>
                              <span className="col-span-3 text-center">6502</span>
                            </div>
                          </div>
                        </>
                      )}

                      {idx === 3 && (
                        <>
                          {/* Панель переключения Таблица: Журнал / График */}
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <div className="inline-flex bg-[#F1F5F9] rounded-lg p-0.5 gap-0.5 text-[10px] font-bold">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setStatsJournalTab('chart');
                                }}
                                className={`px-2 py-0.5 rounded-md cursor-pointer ${
                                  statsJournalTab === 'chart'
                                    ? 'bg-[#1D2023] text-white'
                                    : 'text-[#64748B]'
                                }`}
                              >
                                График
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setStatsJournalTab('journal');
                                }}
                                className={`px-2 py-0.5 rounded-md cursor-pointer ${
                                  statsJournalTab === 'journal'
                                    ? 'bg-[#1D2023] text-white'
                                    : 'text-[#64748B]'
                                }`}
                              >
                                Таблица: Журнал
                              </button>
                            </div>

                            {statsJournalTab === 'chart' ? (
                              <div className="inline-flex bg-[#F1F5F9] rounded-lg p-0.5 gap-0.5 text-[9.5px] font-bold">
                                {(
                                  [
                                    { id: 'day', label: 'День' },
                                    { id: 'week', label: 'Неделя' },
                                    { id: 'month', label: 'Месяц' },
                                  ] as const
                                ).map((p) => (
                                  <button
                                    key={p.id}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setStatsChartPeriod(p.id);
                                      setStatsActiveHourIdx(0);
                                    }}
                                    className={`px-1.5 py-0.5 rounded cursor-pointer ${
                                      statsChartPeriod === p.id
                                        ? 'bg-white text-[#0F172A] shadow-2xs'
                                        : 'text-[#64748B]'
                                    }`}
                                  >
                                    {p.label}
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <div className="inline-flex bg-[#F1F5F9] rounded-lg p-0.5 gap-0.5 text-[9.5px] font-bold tabular-nums">
                                {(['23:55', '00:01'] as const).map((t) => (
                                  <button
                                    key={t}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setAntifraudTime(t);
                                    }}
                                    className={`px-1.5 py-0.5 rounded cursor-pointer ${
                                      antifraudTime === t
                                        ? t === '00:01'
                                          ? 'bg-[#1D2023] text-white'
                                          : 'bg-white text-[#0F172A] shadow-2xs'
                                        : 'text-[#64748B]'
                                    }`}
                                  >
                                    {t} МСК
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>

                          {statsJournalTab === 'chart' ? (
                            <div className="grid grid-cols-12 gap-2 flex-1 min-h-0">
                              {/* Левый блок: Динамика звонков (кликабельные столбцы) */}
                              <div className="col-span-7 rounded-xl border border-[#E2E8F0] p-2 flex flex-col justify-between bg-[#F8FAFC]">
                                <div className="flex items-center justify-between text-[10px]">
                                  <span className="font-bold text-[#0F172A]">Динамика звонков</span>
                                  <span className="font-bold text-[#166534] tabular-nums">
                                    {activeHourBar.label}: {activeHourBar.calls} зв ·{' '}
                                    {activeHourBar.conv}
                                  </span>
                                </div>

                                <div className="flex items-end justify-between gap-1.5 h-[106px] px-1 pt-2">
                                  {hourStatsByPeriod.map((bar, bIdx) => {
                                    const maxCalls = Math.max(
                                      1,
                                      ...hourStatsByPeriod.map((x) => x.calls)
                                    );
                                    const hPct = Math.round((bar.calls / maxCalls) * 100);
                                    const isSel = statsActiveHourIdx === bIdx;
                                    return (
                                      <button
                                        key={bar.label}
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setStatsActiveHourIdx(bIdx);
                                        }}
                                        className="flex-1 flex flex-col items-center gap-1 h-full justify-end cursor-pointer group"
                                      >
                                        <span className="text-[8.5px] font-bold text-[#475569] tabular-nums">
                                          {bar.calls > 0 ? bar.calls : '0'}
                                        </span>
                                        <div
                                          className={`w-full max-w-[20px] h-[72px] rounded-full bg-[#E2E8F0]/70 p-0.5 flex flex-col justify-end transition-all ${
                                            isSel ? 'ring-2 ring-[#2563EB]/40' : ''
                                          }`}
                                        >
                                          {bar.calls > 0 && (
                                            <div
                                              style={{ height: `${Math.max(22, hPct)}%` }}
                                              className="w-full rounded-full overflow-hidden flex flex-col"
                                            >
                                              {bar.ref > 0 && (
                                                <div className="flex-1 bg-[#E30613]" />
                                              )}
                                              {bar.unreach > 0 && (
                                                <div className="flex-1 bg-[#F59E0B]" />
                                              )}
                                              {bar.auto > 0 && (
                                                <div className="flex-1 bg-[#6366F1]" />
                                              )}
                                              {bar.cb > 0 && (
                                                <div className="flex-1 bg-[#0077FF]" />
                                              )}
                                              {bar.mnp > 0 && (
                                                <div className="flex-1 bg-[#00B956]" />
                                              )}
                                            </div>
                                          )}
                                        </div>
                                        <span
                                          className={`text-[8.5px] tabular-nums ${
                                            isSel
                                              ? 'font-bold text-[#0F172A]'
                                              : 'font-medium text-[#64748B]'
                                          }`}
                                        >
                                          {bar.label}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              {/* Правый блок: Итоги по категориям + кликабельные строки */}
                              <div className="col-span-5 rounded-xl border border-[#E2E8F0] p-2 flex flex-col justify-between bg-white">
                                <div className="flex items-center justify-between">
                                  <span className="text-[10px] font-bold text-[#0F172A]">
                                    Итоги
                                  </span>
                                  <span className="text-[11px] font-black text-[#166534] tabular-nums">
                                    70% (7/10)
                                  </span>
                                </div>
                                <div className="space-y-1 my-auto">
                                  {categorySummary.map((cat, cIdx) => (
                                    <button
                                      key={cat.name}
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setStatsActiveCatIdx((prev) =>
                                          prev === cIdx ? null : cIdx
                                        );
                                      }}
                                      className={`w-full flex items-center justify-between text-[9.5px] px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                                        statsActiveCatIdx === cIdx
                                          ? 'bg-[#F1F5F9] font-bold'
                                          : 'hover:bg-[#F8FAFC]'
                                      }`}
                                    >
                                      <span className="flex items-center gap-1 truncate">
                                        <span
                                          className="w-2 h-2 rounded-full shrink-0"
                                          style={{ backgroundColor: cat.color }}
                                        />
                                        <span className="truncate text-[#1D2023]">{cat.name}</span>
                                      </span>
                                      <span className="font-bold text-[#475569] tabular-nums shrink-0">
                                        {cat.count} · {cat.pct}
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-1.5 flex-1 flex flex-col justify-between">
                              <div
                                className={`px-2.5 py-1 rounded-lg text-[10px] font-semibold flex items-center justify-between ${
                                  isNightMasked
                                    ? 'bg-[#1D2023] text-white'
                                    : 'bg-[#F8FAFC] text-[#475569] border border-[#E2E8F0]'
                                }`}
                              >
                                <span className="inline-flex items-center gap-1">
                                  {isNightMasked ? (
                                    <EyeOff className="w-3 h-3 text-amber-300" />
                                  ) : (
                                    <ShieldCheck className="w-3 h-3 text-[#166534]" />
                                  )}
                                  <span>
                                    {isNightMasked
                                      ? 'Ночной антифрод 00:00–07:00 активен'
                                      : 'Дневной режим: номера открыты'}
                                  </span>
                                </span>
                                <span className="tabular-nums font-bold">{antifraudTime}</span>
                              </div>

                              <div className="border border-[#E2E8F0] rounded-xl overflow-hidden text-[9.5px] tabular-nums">
                                <div className="grid grid-cols-12 bg-[#F8FAFC] border-b border-[#E2E8F0] font-bold text-[#475569] px-2 py-1">
                                  <span className="col-span-2">Время</span>
                                  <span className="col-span-3">Сотрудник</span>
                                  <span className="col-span-3">Телефон</span>
                                  <span className="col-span-2">Тип</span>
                                  <span className="col-span-2">Ссылка</span>
                                </div>
                                <div className="divide-y divide-[#F1F5F9]">
                                  {[
                                    {
                                      time: '18:46',
                                      emp: 'Клименко К.',
                                      phone: isNightMasked ? '+7 999 ***' : '79999999999',
                                      type: 'MNP',
                                      typeCls: 'bg-[#DCFCE7] text-[#166534]',
                                      link: isNightMasked ? '***' : 'crm.mts/999',
                                    },
                                    {
                                      time: '18:45',
                                      emp: 'Анжела',
                                      phone: isNightMasked ? '+7 999 ***' : '79999999999',
                                      type: 'Недозвон',
                                      typeCls: 'bg-[#FEF3C7] text-[#92400E]',
                                      link: isNightMasked ? '***' : 'crm.mts/999',
                                    },
                                    {
                                      time: '18:43',
                                      emp: 'Анжела',
                                      phone: isNightMasked ? '+7 921 ***' : '79219876543',
                                      type: 'По врем.',
                                      typeCls: 'bg-[#DBEAFE] text-[#1D4ED8]',
                                      link: isNightMasked ? '***' : 'Вернуть',
                                    },
                                  ].map((row, rIdx) => (
                                    <div
                                      key={rIdx}
                                      className="grid grid-cols-12 items-center px-2 py-1 text-[#0F172A]"
                                    >
                                      <span className="col-span-2">{row.time}</span>
                                      <span className="col-span-3 truncate">{row.emp}</span>
                                      <span className="col-span-3 truncate font-medium">
                                        {row.phone}
                                      </span>
                                      <span className="col-span-2 pr-1">
                                        <span
                                          className={`inline-block px-1 py-0.2 rounded text-[8.5px] font-bold ${row.typeCls}`}
                                        >
                                          {row.type}
                                        </span>
                                      </span>
                                      <span className="col-span-2 truncate text-[#64748B]">
                                        {row.link}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      }

      // =========================================================================
      // БЛОК v3.0.0 BETA — СЛАЙД 4 из 6: Условия конкурентов (запуск из Капли + реальная панель)
      // =========================================================================
      case 'v3-competitors': {
        const compList = [
          {
            id: 'megafon' as const,
            name: 'Мегафон',
            logo: 'assets/aistudio/megafon_75712b30.png',
            notes: 'Скрытая скидка 35% при переносе номера на 12 мес. Безлимит на мессенджеры и 50 ГБ.',
            shotTitle: 'ЛК Мегафон • Скидка MNP',
          },
          {
            id: 'beeline' as const,
            name: 'Билайн',
            logo: 'assets/aistudio/beeline_a83f0c98.png',
            notes: 'Компенсация 1-й абонентской платы, тариф 490,00 ₽/мес и сохранение минут.',
            shotTitle: 'Билайн • Удержание MNP',
          },
          {
            id: 't2' as const,
            name: 'Т2',
            logo: 'assets/aistudio/t2_2f16c63a.png',
            notes: 'Вечные минуты и ГБ, заморозка цены на 2026 г. при отмене переноса.',
            shotTitle: 'Т2 • Заморозка цены',
          },
          {
            id: 'tmobile' as const,
            name: 'Т-мобайл',
            logo: 'assets/aistudio/tbank_e7c71178.png',
            notes: 'Бесплатная связь с картой Pro/Premium, 1200 мин и кешбэк на баланс.',
            shotTitle: 'Т-мобайл • Тарифы 2026',
          },
        ];
        const activeOp = compList.find((o) => o.id === demoCompOperator) || compList[0];

        return (
          <div className="w-full h-full flex flex-col items-center justify-center p-2 sm:p-3.5 select-none">
            <div className="w-full max-w-[465px] h-[340px] rounded-2xl bg-[#E9EDF2] border border-[#D5DCE6] relative overflow-hidden p-3 flex flex-col justify-between shadow-inner">
              {/* Шапка мини-АРМ: показывает реальный контекст + откуда открывается */}
              <div className="flex items-center justify-between gap-2 text-[10.5px] font-semibold text-[#475569]">
                <span>Экран АРМ удержания</span>
                <span className="px-2 py-0.5 rounded-full bg-white text-[#1D2023] border border-[#CBD5E1] text-[10px]">
                  {compPanelOpen ? 'Нажмите 4-ю кнопку Капли для скрытия' : 'Нажмите 4-ю кнопку Капли, чтобы открыть'}
                </span>
              </div>

              {/* Главная область: слева карточка + справа столбик круглых логотипов + сама Капля у правого края */}
              <div className="relative flex-1 flex items-center justify-end gap-2 pr-10 my-1">
                {/* Реальная боковая панель MnpCompetitorsSidePanel */}
                {compPanelOpen ? (
                  <div className="flex items-start gap-2 animate-in fade-in duration-150">
                    {/* Карточка выбранного оператора (реальный дизайн) */}
                    <div
                      className={`w-[248px] bg-white border border-[#EBECEF] rounded-2xl shadow-lg overflow-hidden transition-transform ${
                        compDetachedDemo ? '-translate-y-1.5 ring-2 ring-[#0077FF]/30' : ''
                      }`}
                    >
                      <div className="px-3 py-2 border-b border-[#F1F3F5] flex items-center justify-between gap-1.5">
                        <span className="text-xs font-bold text-[#1D2023] truncate">
                          {activeOp.name}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setCompSharePickerOpen((p) => !p);
                              setCompSentState(false);
                            }}
                            className="h-6 px-2 rounded-full bg-[#F5F6F8] hover:bg-[#EAECEF] text-[#1D2023] text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Share2 className="w-2.5 h-2.5" />
                            <span>Поделиться</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setCompPanelOpen(false)}
                            className="w-6 h-6 rounded-full bg-[#F5F6F8] hover:bg-[#EAECEF] text-[#1D2023] flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      <div className="p-2.5 space-y-2.5">
                        {compSharePickerOpen ? (
                          <div className="space-y-2">
                            <div className="text-[10.5px] font-bold text-[#626C77]">
                              Отправить «{activeOp.name}» коллеге:
                            </div>
                            {compSentState ? (
                              <div className="p-2 rounded-xl bg-[#DCFCE7] text-[#166534] text-[10.5px] font-bold flex items-center justify-between">
                                <span>Отправлено: Тарантина И.</span>
                                <button
                                  type="button"
                                  onClick={() => setCompSharePickerOpen(false)}
                                  className="underline cursor-pointer"
                                >
                                  Назад
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center justify-between gap-2 bg-[#F8FAFC] p-2 rounded-xl border border-[#E2E8F0]">
                                <span className="text-[11px] font-semibold text-[#1D2023]">
                                  Тарантина Ирина (ВС)
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setCompSentState(true)}
                                  className="h-6 px-2.5 rounded-lg bg-[#E30613] text-white text-[10px] font-bold cursor-pointer"
                                >
                                  Отправить
                                </button>
                              </div>
                            )}
                          </div>
                        ) : (
                          <>
                            {/* Блок Скриншоты */}
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[10px]">
                                <span className="font-bold text-[#626C77]">Скриншоты</span>
                                <span className="font-bold text-[#0077FF]">+ Добавить</span>
                              </div>
                              <div className="grid grid-cols-2 gap-1.5">
                                <div className="rounded-lg border border-[#EBECEF] bg-[#F4F5F7] p-1.5 aspect-video flex flex-col justify-between">
                                  <span className="text-[8.5px] font-bold text-[#1D2023] leading-tight">
                                    {activeOp.shotTitle}
                                  </span>
                                  <span className="h-1.5 w-2/3 rounded bg-[#0077FF]/30" />
                                </div>
                                <div className="rounded-lg border border-dashed border-[#D5D8DD] bg-[#F8FAFC] aspect-video flex items-center justify-center text-[8.5px] text-[#626C77] text-center px-1">
                                  Ctrl + V
                                </div>
                              </div>
                            </div>

                            {/* Блок Описание условий */}
                            <div className="space-y-1 pt-1.5 border-t border-[#F1F3F5]">
                              <div className="flex items-center justify-between text-[10px]">
                                <span className="font-bold text-[#626C77]">Описание условий</span>
                                <span className="px-2 py-0.5 rounded-full bg-[#F5F6F8] text-[#1D2023] font-bold">
                                  Изменить
                                </span>
                              </div>
                              <div className="rounded-xl bg-[#F4F5F7] px-2.5 py-2 text-[10.5px] text-[#1D2023] leading-snug">
                                {activeOp.notes}
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Капсула круглых логотипов (реальная боковая полоска) */}
                    <div className="bg-[#F4F5F7]/95 border border-[#EBECEF] rounded-2xl p-1.5 shadow-md flex flex-col items-center gap-1.5 shrink-0">
                      <div className="w-full flex items-center justify-between gap-1 pb-1 border-b border-[#EBECEF]">
                        <button
                          type="button"
                          onClick={() => setCompDetachedDemo((p) => !p)}
                          title="Вынести за окно"
                          className={`w-5 h-5 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                            compDetachedDemo
                              ? 'bg-[#0077FF] text-white'
                              : 'bg-white text-[#1D2023] hover:bg-[#EAECEF]'
                          }`}
                        >
                          <ExternalLink className="w-2.5 h-2.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setCompPanelOpen(false)}
                          className="w-5 h-5 rounded-full bg-white text-[#626C77] hover:text-[#E30613] flex items-center justify-center cursor-pointer"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </div>

                      {compList.map((op) => {
                        const isSel = op.id === activeOp.id;
                        return (
                          <button
                            key={op.id}
                            type="button"
                            onClick={() => {
                              setDemoCompOperator(op.id);
                              setCompSharePickerOpen(false);
                            }}
                            title={op.name}
                            className={`w-9 h-9 rounded-full overflow-hidden bg-white transition-all cursor-pointer shrink-0 ${
                              isSel
                                ? 'ring-2 ring-[#FF0023] ring-offset-1 shadow-sm scale-105'
                                : 'ring-1 ring-[#EBECEF] hover:scale-105'
                            }`}
                          >
                            <img
                              src={op.logo}
                              alt={op.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center text-center pr-4 gap-2">
                    <div className="text-xs font-bold text-[#1D2023]">
                      Панель скрыта
                    </div>
                    <div className="text-[11px] text-[#626C77] max-w-[230px]">
                      Нажмите на 4-ю сферу «Условия конкурентов» у Капли справа, чтобы открыть её
                    </div>
                  </div>
                )}

                {/* Реальная точка запуска: Капля у правого края + 4-я кнопка Конкурентов */}
                <div className="absolute right-[-6px] bottom-2 flex flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCompPanelOpen((p) => !p)}
                    title="Условия конкурентов (MNP) — 4-я кнопка Капли"
                    className={`pearl-droplet-sphere w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-transform active:scale-95 ${
                      compPanelOpen ? 'ring-2 ring-[#0077FF]' : 'ring-2 ring-[#E30613]/60'
                    }`}
                  >
                    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none">
                      <rect
                        x="3"
                        y="4.2"
                        width="8.2"
                        height="15.6"
                        rx="2.3"
                        fill="rgba(255,255,255,0.85)"
                        stroke="#56606B"
                        strokeWidth="1.6"
                      />
                      <rect
                        x="12.8"
                        y="4.2"
                        width="8.2"
                        height="15.6"
                        rx="2.3"
                        fill="rgba(255,255,255,0.85)"
                        stroke="#0077FF"
                        strokeWidth="1.6"
                      />
                      <circle cx="16.9" cy="15.3" r="1.5" fill="#E30613" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompPanelOpen((p) => !p)}
                    style={{ animation: 'none' }}
                    title="Капля у правого края экрана"
                    className="pearl-slime-sphere w-11 h-11 rounded-full cursor-pointer"
                  />
                </div>
              </div>

              <div className="text-[10px] font-medium text-[#64748B] flex items-center justify-between">
                <span>
                  {compDetachedDemo
                    ? 'Режим «За окно»: отображается поверх браузера и CRM'
                    : 'Закреплено у края окна • Перетягивается к левой или правой границе'}
                </span>
              </div>
            </div>
          </div>
        );
      }

      // =========================================================================
      // БЛОК v3.0.0 BETA — СЛАЙД 5 из 6: Умная «Капля» (реальный внешний вид без анимаций)
      // =========================================================================
      case 'v3-smart-pearl': {
        const realTools = [
          {
            id: 'book' as const,
            label: 'Статистика группы',
            desc: 'Книга с таблицами смены, выполнением плана и графиками',
          },
          {
            id: 'kalka' as const,
            label: 'Калька',
            desc: 'Прозрачные зоны фиксации звонков, сохранений и таймера',
          },
          {
            id: 'timer' as const,
            label: 'Таймер Ready',
            desc: 'Обратный отсчёт ЧЧ:ММ:СС поверх любых рабочих окон',
          },
          {
            id: 'competitors' as const,
            label: 'Условия конкурентов',
            desc: 'Панель логотипов, скриншотов и условий операторов MNP',
          },
        ];

        const activeToolInfo =
          realTools.find((t) => t.id === pearlSelectedTool) || realTools[0];

        return (
          <div className="w-full h-full flex flex-col items-center justify-center p-2 sm:p-3.5 select-none">
            <div className="w-full max-w-[460px] h-[340px] rounded-2xl bg-[#E8ECF2] border border-[#D5DCE6] relative overflow-hidden p-4 flex flex-col justify-between shadow-inner">
              {/* Мини-макет основного окна программы */}
              <div className="w-[78%] bg-white/95 rounded-xl p-3 border border-white shadow-2xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[#1D2023]">
                    Окно программы АРМ МТС
                  </span>
                  <span className="text-[10px] text-[#64748B]">Правый край экрана</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <div className="h-7 rounded-lg bg-[#F4F5F7]" />
                  <div className="h-7 rounded-lg bg-[#F4F5F7]" />
                  <div className="h-7 rounded-lg bg-[#F4F5F7]" />
                </div>
                <div className="h-2.5 w-3/5 rounded bg-[#F1F5F9]" />
              </div>

              {/* Описание выбранного раздела из Капли */}
              <div className="w-[74%] bg-white/95 rounded-xl p-2.5 border border-[#E2E8F0] shadow-xs">
                <div className="text-[11px] font-bold text-[#1D2023]">
                  {pearlExpanded
                    ? activeToolInfo.label
                    : 'Капля прижата к правому краю экрана'}
                </div>
                <div className="text-[10.5px] text-[#64748B] mt-0.5 leading-snug">
                  {pearlExpanded
                    ? activeToolInfo.desc
                    : 'Нажмите на перламутровую сферу справа, чтобы раскрыть 4 инструмента'}
                </div>
              </div>

              {/* РЕАЛЬНАЯ КАПЛЯ, ПРИКРЕПЛЁННАЯ К ПРАВОМУ КРАЮ (без анимации и без лишних пульсаций) */}
              <div className="absolute right-[-18px] bottom-6 flex items-end gap-2.5">
                {/* Веер из 4 реальных жемчужных сфер с реальными SVG-иконками из EdgeQuickDock */}
                <div
                  className={`flex flex-col items-end gap-2 mr-1 mb-1 transition-all duration-200 ${
                    pearlExpanded
                      ? 'opacity-100 translate-x-0 pointer-events-auto'
                      : 'opacity-0 translate-x-4 pointer-events-none'
                  }`}
                >
                  {realTools.map((tool, tIdx) => {
                    const isToolSel = pearlSelectedTool === tool.id;
                    // Небольшой естественный веерный отступ по дуге, как в EdgeQuickDock
                    const arcOffset = tIdx === 0 || tIdx === 3 ? 'translate-x-1' : '-translate-x-2';
                    return (
                      <div key={tool.id} className={`flex items-center gap-2 ${arcOffset}`}>
                        <button
                          type="button"
                          onClick={() => setPearlSelectedTool(tool.id)}
                          className={`px-2.5 py-1 rounded-lg text-[10.5px] font-semibold shadow-xs border cursor-pointer transition-colors ${
                            isToolSel
                              ? 'bg-[#1D2023] text-white border-[#1D2023]'
                              : 'bg-white text-[#1D2023] border-[#E2E8F0] hover:bg-[#F8FAFC]'
                          }`}
                        >
                          {tool.label}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPearlSelectedTool(tool.id)}
                          title={tool.label}
                          className={`pearl-droplet-sphere w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-transform ${
                            isToolSel ? 'ring-2 ring-[#2563EB] scale-105' : ''
                          }`}
                        >
                          {tool.id === 'book' && (
                            <svg viewBox="0 0 24 24" className="w-[17px] h-[17px]" fill="none">
                              <path
                                d="M12 6.2C9.7 4.7 6.1 4.4 3.4 5.3C2.8 5.5 2.4 6.1 2.4 6.7V17.4C2.4 18.1 3.0 18.6 3.7 18.4C6.3 17.6 9.6 17.9 12 19.4C14.4 17.9 17.7 17.6 20.3 18.4C21.0 18.6 21.6 18.1 21.6 17.4V6.7C21.6 6.1 21.2 5.5 20.6 5.3C17.9 4.4 14.3 4.7 12 6.2Z"
                                fill="rgba(255, 255, 255, 0.78)"
                                stroke="#56606B"
                                strokeWidth="1.75"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                              <path
                                d="M12 6.2V19.4"
                                stroke="#56606B"
                                strokeWidth="1.65"
                                strokeLinecap="round"
                              />
                              <path
                                d="M15.8 5.2V10.6L17.1 9.5L18.4 10.6V5.1"
                                fill="rgba(227, 6, 19, 0.16)"
                                stroke="#E30613"
                                strokeWidth="1.2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          )}
                          {tool.id === 'kalka' && (
                            <svg viewBox="0 0 24 24" className="w-[17px] h-[17px]" fill="none">
                              <rect
                                x="3.2"
                                y="6.8"
                                width="12.2"
                                height="12.2"
                                rx="3"
                                fill="rgba(255, 255, 255, 0.72)"
                                stroke="#56606B"
                                strokeWidth="1.65"
                              />
                              <rect
                                x="8.4"
                                y="3.6"
                                width="12.4"
                                height="12.4"
                                rx="3"
                                fill="rgba(255, 255, 255, 0.84)"
                                stroke="#0077FF"
                                strokeWidth="1.6"
                                strokeDasharray="2.4 1.8"
                              />
                              <circle cx="14.6" cy="9.8" r="1.75" fill="#E30613" />
                            </svg>
                          )}
                          {tool.id === 'timer' && (
                            <svg viewBox="0 0 24 24" className="w-[17px] h-[17px]" fill="none">
                              <path
                                d="M9.6 2.8H14.4M12 2.8V5.1"
                                stroke="#56606B"
                                strokeWidth="1.75"
                                strokeLinecap="round"
                              />
                              <circle
                                cx="12"
                                cy="13.2"
                                r="7.6"
                                fill="rgba(255, 255, 255, 0.82)"
                                stroke="#56606B"
                                strokeWidth="1.75"
                              />
                              <path
                                d="M12 9.4V13.2L14.7 14.8"
                                stroke="#E30613"
                                strokeWidth="1.75"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          )}
                          {tool.id === 'competitors' && (
                            <svg viewBox="0 0 24 24" className="w-[17px] h-[17px]" fill="none">
                              <rect
                                x="3"
                                y="4.2"
                                width="8.2"
                                height="15.6"
                                rx="2.3"
                                fill="rgba(255, 255, 255, 0.85)"
                                stroke="#56606B"
                                strokeWidth="1.6"
                              />
                              <rect
                                x="12.8"
                                y="4.2"
                                width="8.2"
                                height="15.6"
                                rx="2.3"
                                fill="rgba(255, 255, 255, 0.85)"
                                stroke="#0077FF"
                                strokeWidth="1.6"
                              />
                              <circle cx="16.9" cy="15.3" r="1.5" fill="#E30613" />
                            </svg>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Главная жемчужная сфера, прикреплённая к краю */}
                <button
                  type="button"
                  onClick={() => setPearlExpanded((prev) => !prev)}
                  style={{ animation: 'none' }}
                  title={pearlExpanded ? 'Нажмите, чтобы свернуть Каплю' : 'Нажмите, чтобы раскрыть Каплю'}
                  className="pearl-slime-sphere w-[72px] h-[72px] rounded-full shrink-0 cursor-pointer transition-transform active:scale-95"
                />
              </div>
            </div>
          </div>
        );
      }

      // =========================================================================
      // БЛОК v3.0.0 BETA — СЛАЙД 6 из 6: Реальная «Калька» и «Таймер Ready»
      // =========================================================================
      case 'v3-kalka-ready': {
        const triggerKalkaZone = (kind: 'calls' | 'saved') => {
          setDemoKalkaFlash(kind);
          if (kind === 'calls') setDemoKalkaCalls((c) => c + 1);
          if (kind === 'saved') setDemoKalkaSaved((c) => c + 1);
          window.setTimeout(() => setDemoKalkaFlash(null), 260);
        };

        return (
          <div className="w-full h-full flex flex-col items-center justify-center p-2 sm:p-3.5 select-none">
            <div className="w-full max-w-[465px] space-y-2.5">
              {/* 1. РЕАЛЬНАЯ «КАЛЬКА»: окно настройки + наложенные зоны поверх кнопки CRM */}
              <div className="bg-white rounded-2xl border border-[#EBECEF] shadow-md overflow-hidden">
                <div className="px-3 py-2 border-b border-[#EBECEF] flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#1D2023]">Калька</span>
                  <div className="inline-flex bg-[#F2F3F7] p-0.5 rounded-lg border border-[#E4E7EC]">
                    {(
                      [
                        { id: 'setup', label: 'Настройка' },
                        { id: 'transparent', label: 'Прозрачный' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setDemoKalkaMode(m.id)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer transition-colors ${
                          demoKalkaMode === m.id
                            ? 'bg-[#1D2023] text-white'
                            : 'text-[#626C77]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-2.5 grid grid-cols-12 gap-2.5 items-center bg-[#F8F9FB]">
                  {/* Список зон из KalkaModal */}
                  <div className="col-span-5 space-y-1.5">
                    <div className="bg-white px-2 py-1 rounded-lg border border-[#EBECEF] flex items-center justify-between text-[10px] font-bold text-[#1D2023]">
                      <span>Калька 1</span>
                      <span className="text-[#0077FF]">Звонки</span>
                    </div>
                    <div className="bg-white px-2 py-1 rounded-lg border border-[#EBECEF] flex items-center justify-between text-[10px] font-bold text-[#1D2023]">
                      <span>Калька 2</span>
                      <span className="text-[#0077FF]">Сохранение</span>
                    </div>
                    <div className="text-[10px] text-[#626C77] tabular-nums flex items-center justify-between px-1">
                      <span>Звонки: {demoKalkaCalls}</span>
                      <span>Сохр: {demoKalkaSaved}</span>
                    </div>
                  </div>

                  {/* Поле внешней CRM с реальными зонами Кальки поверх кнопок */}
                  <div className="col-span-7 bg-[#E8ECF2] rounded-xl p-2 border border-[#D5DCE6] space-y-1.5">
                    <div className="text-[9.5px] font-semibold text-[#475569] flex items-center justify-between">
                      <span>Внешняя CRM</span>
                      <span>Нажмите на кнопку под калькой</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => triggerKalkaZone('calls')}
                        className="relative h-10 rounded-lg bg-white border border-[#CBD5E1] text-[10.5px] font-semibold text-[#1D2023] flex items-center justify-center cursor-pointer hover:bg-[#F8FAFC]"
                      >
                        <span>Позвонить</span>
                        <span
                          className={`absolute inset-0.5 rounded-md flex items-center justify-center text-[9.5px] font-bold transition-all ${
                            demoKalkaMode === 'setup'
                              ? 'bg-white/85 border-2 border-dashed border-[#0077FF] text-[#1D2023]'
                              : demoKalkaFlash === 'calls'
                              ? 'bg-[#0077FF]/25 border border-[#0077FF] text-transparent'
                              : 'bg-[#0077FF]/[0.03] border border-[#0077FF]/35 text-transparent'
                          }`}
                        >
                          1 • Звонки
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => triggerKalkaZone('saved')}
                        className="relative h-10 rounded-lg bg-white border border-[#CBD5E1] text-[10.5px] font-semibold text-[#1D2023] flex items-center justify-center cursor-pointer hover:bg-[#F8FAFC]"
                      >
                        <span>Удержан</span>
                        <span
                          className={`absolute inset-0.5 rounded-md flex items-center justify-center text-[9.5px] font-bold transition-all ${
                            demoKalkaMode === 'setup'
                              ? 'bg-white/85 border-2 border-dashed border-[#0077FF] text-[#1D2023]'
                              : demoKalkaFlash === 'saved'
                              ? 'bg-[#0077FF]/25 border border-[#0077FF] text-transparent'
                              : 'bg-[#0077FF]/[0.03] border border-[#0077FF]/35 text-transparent'
                          }`}
                        >
                          2 • Сохр.
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* 2. РЕАЛЬНЫЙ «ТАЙМЕР READY» с правым полукруглым язычком */}
              <div className="flex items-center justify-center">
                <div className="flex items-center">
                  <div className="w-[335px] bg-white rounded-2xl border border-[#EBECEF] shadow-md overflow-hidden">
                    {!demoReadyRunning && (
                      <div className="px-3 py-2 border-b border-[#EBECEF] flex items-center justify-between">
                        <span className="text-xs font-bold text-[#1D2023]">Таймер Ready</span>
                        <div className="flex items-center gap-1 text-[10px] font-bold text-[#1D2023]">
                          <span className="px-2 py-0.5 rounded-full bg-[#F2F3F7] inline-flex items-center gap-1">
                            <ExternalLink className="w-2.5 h-2.5" />
                            <span>За окно</span>
                          </span>
                        </div>
                      </div>
                    )}

                    <div className="p-2.5 space-y-2">
                      {/* Главный ряд ЧЧ:ММ:СС + Старт/Пауза + Сброс */}
                      <div className="flex items-center gap-2">
                        <div
                          className={`flex-1 h-9 px-3 rounded-xl border flex items-center justify-center ${
                            demoReadyRunning
                              ? 'bg-[#F8F9FB] border-[#0077FF]'
                              : 'bg-[#F8F9FB] border-[#E4E7EC]'
                          }`}
                        >
                          <span className="text-lg font-black text-[#1D2023] tabular-nums tracking-tight leading-none">
                            {formatTimerHms(demoReadySeconds)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setDemoReadyRunning((p) => !p)}
                          className={`h-9 px-3.5 rounded-xl text-xs font-bold text-white cursor-pointer transition-colors ${
                            demoReadyRunning
                              ? 'bg-[#1D2023] hover:bg-[#2F343A]'
                              : 'bg-[#FF0023] hover:bg-[#E30613]'
                          }`}
                        >
                          {demoReadyRunning ? 'Пауза' : 'Старт'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDemoReadyRunning(false);
                            setDemoReadySeconds(900);
                          }}
                          className="h-9 px-3 rounded-xl bg-[#F2F3F7] hover:bg-[#E5E7EB] text-xs font-bold text-[#1D2023] cursor-pointer"
                        >
                          Сброс
                        </button>
                      </div>

                      {/* Избранное (скрывается при запуске в компактный режим) */}
                      {!demoReadyRunning && (
                        <div className="pt-2 border-t border-[#EBECEF] flex items-center justify-between gap-2">
                          <span className="text-[10.5px] font-semibold text-[#8C95A0]">
                            Избранное
                          </span>
                          <div className="flex items-center gap-1.5">
                            {[
                              { label: '00:05:00', sec: 300 },
                              { label: '00:15:00', sec: 900 },
                              { label: '00:30:00', sec: 1800 },
                            ].map((fav) => (
                              <button
                                key={fav.label}
                                type="button"
                                onClick={() => setDemoReadySeconds(fav.sec)}
                                className={`h-6 px-2 rounded-lg border text-[10.5px] font-bold tabular-nums cursor-pointer ${
                                  demoReadySeconds === fav.sec
                                    ? 'bg-[#F2F7FF] border-[#0077FF] text-[#0055CC]'
                                    : 'bg-[#F8F9FB] border-[#EBECEF] text-[#1D2023]'
                                }`}
                              >
                                {fav.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Фирменный полукруглый язычок справа для растягивания */}
                  <div
                    title="Язычок масштабирования таймера"
                    className="w-3.5 h-8 rounded-r-full bg-white/80 border border-l-0 border-[#D5D8DD] shadow-xs flex items-center justify-center gap-0.5 shrink-0"
                  >
                    <span className="w-[1.5px] h-3 rounded-full bg-[#626C77]/60" />
                    <span className="w-[1.5px] h-3 rounded-full bg-[#626C77]/60" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      }

      // =========================================================================
      // БЛОК v2.8.0 — СЛАЙД 1 из 4: Режим «Поделиться» и отправка (одинарная анимация)
      // =========================================================================
      case 'share-step-1-select': {
        const demoShareCards = [
          {
            phone: '+7 (999) 999-99-97',
            timer: '1:58:28',
            attempt: 'Перезвон (0/3)',
            note: 'Клиент 3',
          },
          {
            phone: '+7 (999) 999-99-98',
            timer: '58:10',
            attempt: 'Перезвон (0/3)',
            note: 'Клиент 2',
          },
          {
            phone: '+7 (999) 999-99-99',
            timer: '27:51',
            attempt: 'Перезвон (0/3)',
            note: 'Клиент 1',
          },
        ];

        return (
          <div className="w-full h-full flex flex-col items-center justify-center p-3 sm:p-5 select-none relative overflow-hidden">
            <div className="w-full max-w-[455px] flex flex-col gap-2.5">
              {/* Реальная панель из ClientQueue.tsx: Снять выделение | Иконка Поделиться | Сформировать ссылку */}
              <div className="bg-white rounded-2xl px-3 py-2 border border-[#F1F3F5] shadow-xs flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="h-8 px-3 rounded-xl bg-[#F1F3F5] text-[#1D2023] text-[11px] font-bold flex items-center">
                    Снять выделение
                  </span>
                  <span className="w-8 h-8 rounded-xl bg-[#E5E7EB] text-[#1D2023] flex items-center justify-center">
                    <Share2 className="w-3.5 h-3.5" />
                  </span>
                </div>

                <button
                  type="button"
                  onClick={triggerSingleShareAnimation}
                  className="h-8 px-3.5 rounded-xl bg-[#F1F3F5] hover:bg-[#E5E7EB] text-[#1D2023] text-[11px] font-bold flex items-center gap-1.5 transition-all cursor-pointer"
                  title="Нажмите, чтобы повторить анимацию отправки"
                >
                  {shareSendAnimating ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#1D2023] stroke-[2.5]" />
                      <span>Скопировано</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-[#626C77]" />
                      <span>Сформировать ссылку</span>
                    </>
                  )}
                </button>
              </div>

              {/* 3 карточки из реальной очереди с круглыми черными чекбоксами слева и одинарной анимацией */}
              <div className="relative flex flex-col gap-2 min-h-[248px] justify-center">
                {demoShareCards.map((card, idx) => (
                  <div
                    key={card.phone}
                    style={{
                      transitionDelay: shareSendAnimating ? `${idx * 55}ms` : '0ms',
                    }}
                    className={`bg-white rounded-2xl p-2.5 sm:p-3 border border-[#F1F3F5] shadow-xs transition-all duration-500 ease-out ${
                      shareSendAnimating
                        ? 'translate-x-28 opacity-0 blur-[4px] scale-[0.99]'
                        : 'translate-x-0 opacity-100 blur-0 scale-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 h-5 rounded-full bg-[#1D2023] text-white flex items-center justify-center shrink-0">
                          <Check className="w-3 h-3 stroke-[2.5]" />
                        </span>
                        <span className="w-6 h-6 rounded-xl bg-red-50 text-[#E30613] flex items-center justify-center shrink-0">
                          <Phone className="w-3 h-3" />
                        </span>
                        <span className="text-[13px] font-medium text-[#1D2023] whitespace-nowrap tabular-nums">
                          {card.phone}
                        </span>
                        <span className="text-gray-300">•</span>
                        <span className="text-[11px] text-[#626C77] font-medium">
                          Москва
                        </span>
                      </div>

                      <span className="h-7 px-3 rounded-full bg-[#00B956] text-white text-[10.5px] font-bold flex items-center gap-1 shrink-0">
                        <Check className="w-3 h-3 stroke-[2.5]" />
                        <span>Сохранен</span>
                      </span>
                    </div>

                    <div className="mt-2 pt-2 border-t border-[#F1F3F5] flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-xl bg-[#F4F5F7] border border-[#E2E8F0] text-[#1D2023] text-[10.5px] font-extrabold tabular-nums flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          <span>{card.timer}</span>
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-[#F5F6F8] text-[#1D2023] text-[10px] font-bold flex items-center gap-1">
                          <RotateCw className="w-2.5 h-2.5 text-[#626C77]" />
                          <span>{card.attempt}</span>
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-[#F5F6F8] text-[#1D2023] text-[10px] font-bold">
                          Отказ
                        </span>
                      </div>

                      <span className="text-[10.5px] text-[#626C77] font-medium">
                        {card.note}
                      </span>
                    </div>
                  </div>
                ))}

                {shareSendAnimating && (
                  <div className="absolute inset-0 flex items-center justify-center animate-in fade-in zoom-in-95 duration-200">
                    <div className="w-full max-w-[380px] bg-white rounded-2xl shadow-2xl border border-[#EBECEF] p-3.5 text-[#1D2023]">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-full bg-[#F4F5F7] text-[#626C77] flex items-center justify-center shrink-0">
                            <ArrowUpRight className="w-4 h-4 stroke-[2]" />
                          </div>
                          <span className="text-[14px] font-bold text-[#1D2023] font-mts-compact">
                            Контактов: 3 шт.
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#F4F5F7] text-[#626C77]">
                            Скопировано
                          </span>
                        </div>
                        <X className="w-4 h-4 text-[#8C95A0]" />
                      </div>
                      <div className="mt-2 pl-10 text-xs font-medium text-[#626C77]">
                        Ссылка скопирована в буфер • отправьте коллеге в чат
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="mt-2.5 text-[11px] font-normal text-slate-500 bg-white/85 backdrop-blur-xs px-3 py-1 rounded-xl shadow-xs border border-slate-200/50">
              Нажмите «Сформировать ссылку», чтобы повторить анимацию отправки
            </div>
          </div>
        );
      }

      // =========================================================================
      // БЛОК v2.8.0 — СЛАЙД 2 из 4: Приём через поле «Ссылка» и вкладка «Переданные»
      // =========================================================================
      case 'share-step-2-receive-link':
        return (
          <div className="w-full h-full flex flex-col items-center justify-center p-3 sm:p-5 select-none relative overflow-hidden">
            <div className="w-full max-w-[450px] flex flex-col gap-3">
              <div className="bg-white rounded-2xl p-3.5 border border-[#F1F3F5] shadow-xs">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-[#626C77]">
                    Поле «Ссылка» в Карте клиента (или нажатие Ctrl + V)
                  </span>
                </div>

                <div className="h-9 px-3 rounded-xl bg-[#F4F5F7] border border-[#0077FF]/40 flex items-center justify-between text-xs text-[#1D2023] font-mono">
                  <span className="truncate">
                    MTS-SHARE-V1::8F42B91C::eyJsZWFkcyI6W3sicnBoIjoiNzk5OTk5...
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-white text-[#1D2023] font-sans font-bold text-[10.5px] shadow-2xs flex items-center gap-1 shrink-0 ml-2 border border-slate-200/70">
                    <ClipboardPaste className="w-3 h-3 text-[#0077FF]" />
                    <span>Вставить</span>
                  </span>
                </div>
              </div>

              <div className="bg-white rounded-2xl shadow-lg border border-[#EBECEF] p-3.5 text-[#1D2023]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-[#F4F5F7] text-[#626C77] flex items-center justify-center shrink-0">
                      <ArrowDownLeft className="w-4 h-4 stroke-[2]" />
                    </div>
                    <span className="text-[14px] font-bold text-[#1D2023] font-mts-compact truncate">
                      Контактов: 3 шт.
                    </span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#F4F5F7] text-[#626C77] shrink-0">
                      Принято
                    </span>
                  </div>
                  <X className="w-4 h-4 text-[#8C95A0] shrink-0" />
                </div>
                <div className="mt-2 pl-10 text-xs font-medium text-[#626C77]">
                  Добавлено в очередь • перенесены таймеры и заметки
                </div>
              </div>

              <div className="bg-white rounded-2xl p-2.5 border border-[#F1F3F5] shadow-xs">
                <div className="text-[10px] font-semibold text-[#626C77] mb-1.5 px-1">
                  В панели очереди коллеги появляется вкладка «Переданные»:
                </div>
                <div className="inline-flex p-1 bg-[#F4F5F7] rounded-xl gap-1 border border-[#EBECEF] w-full overflow-hidden">
                  <span className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[#626C77]">
                    Все
                  </span>
                  <span className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[#626C77]">
                    Пора звонить
                  </span>
                  <span className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[#626C77]">
                    По времени
                  </span>
                  <span className="px-3 py-1 rounded-lg text-[11px] font-bold bg-white text-[#1D2023] shadow-xs">
                    Переданные
                  </span>
                </div>
              </div>
            </div>
          </div>
        );

      // =========================================================================
      // БЛОК v2.8.0 — СЛАЙД 3 из 4: Карточка у коллеги (значок ↙) и «Скопировать результат»
      // =========================================================================
      case 'share-step-3-colleague-work':
        return (
          <div className="w-full h-full flex flex-col items-center justify-center p-3 sm:p-5 select-none relative overflow-hidden">
            <div className="w-full max-w-[455px] flex flex-col gap-3">
              <div className="bg-white rounded-3xl p-3.5 border border-[#F1F3F5] shadow-md">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="w-8 h-8 rounded-xl bg-red-50 text-[#E30613] flex items-center justify-center shrink-0">
                      <Phone className="w-4 h-4 text-[#E30613]" />
                    </div>
                    <span className="text-[15px] font-medium text-[#1D2023] tabular-nums">
                      +7 (999) 999-99-97
                    </span>
                    <span className="w-6 h-6 rounded-lg bg-[#F4F5F7] text-[#626C77] flex items-center justify-center">
                      <Pencil className="w-3 h-3" />
                    </span>
                    <span className="w-6 h-6 rounded-lg bg-[#F4F5F7] text-[#626C77] flex items-center justify-center">
                      <Copy className="w-3 h-3" />
                    </span>
                    <span className="w-6 h-6 rounded-lg bg-blue-50 text-[#0077FF] flex items-center justify-center">
                      <ExternalLink className="w-3 h-3" />
                    </span>
                    <span className="text-gray-300">•</span>
                    <span className="text-xs text-[#626C77] font-medium">Москва</span>

                    <span
                      className="w-6 h-6 rounded-lg bg-[#F4F5F7] text-[#626C77] inline-flex items-center justify-center shrink-0 ring-2 ring-[#0077FF]/30"
                      title="Контакт принят от коллеги"
                    >
                      <ArrowDownLeft className="w-3.5 h-3.5" />
                    </span>
                  </div>

                  <span className="h-8 px-3.5 rounded-full bg-[#00B956] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs shrink-0">
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                    <span>Сохранен</span>
                  </span>
                </div>

                <div className="mt-2.5 pt-2.5 border-t border-[#F1F3F5] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="px-2.5 py-1 rounded-xl text-xs font-extrabold tabular-nums bg-[#F4F5F7] text-[#1D2023] border border-[#E2E8F0] flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      <span>1:58:12</span>
                    </span>
                    <span className="w-7 h-7 rounded-lg bg-[#F4F5F7] text-[#626C77] flex items-center justify-center">
                      <PhoneForwarded className="w-3.5 h-3.5" />
                    </span>
                    <span className="h-7 px-3 rounded-full bg-[#F5F6F8] text-[#1D2023] text-[11px] font-bold flex items-center gap-1">
                      <RotateCw className="w-3 h-3 text-[#626C77]" />
                      <span>Перезвон (0/3)</span>
                    </span>
                    <span className="h-7 px-3 rounded-full bg-[#F5F6F8] text-[#1D2023] text-[11px] font-bold flex items-center">
                      Отказ
                    </span>
                  </div>
                  <span className="text-xs text-[#626C77]">Клиент 3</span>
                </div>
              </div>

              <div className="bg-white rounded-2xl shadow-xl border border-[#EBECEF] p-3.5 text-[#1D2023]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-[#F4F5F7] text-[#626C77] flex items-center justify-center shrink-0">
                      <ArrowDownLeft className="w-4 h-4 stroke-[2]" />
                    </div>
                    <span className="text-[14px] font-bold text-[#1D2023] font-mts-compact truncate tabular-nums">
                      +7 (999) 999-99-97
                    </span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#F4F5F7] text-[#626C77] shrink-0">
                      Сохранен • 2/3
                    </span>
                  </div>
                  <X className="w-4 h-4 text-[#8C95A0] shrink-0" />
                </div>

                <div className="mt-2.5 pl-10 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#626C77] truncate">
                    В работе ещё 1 шт. • можно скопировать сейчас
                  </span>

                  <button
                    type="button"
                    onClick={() => {
                      setCopiedResultDemo(true);
                      setTimeout(() => setCopiedResultDemo(false), 1800);
                    }}
                    className="h-8 px-3.5 rounded-xl bg-[#F1F3F5] hover:bg-[#E5E7EB] text-[#1D2023] text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    {copiedResultDemo ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#1D2023]" />
                        <span>Скопировано</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[#626C77]" />
                        <span>Скопировать результат (2/3)</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );

      // =========================================================================
      // БЛОК v2.8.0 — СЛАЙД 4 из 4: Зачёт ответа у автора (+1 в KPI и «Вернуть в очередь» в пуше)
      // =========================================================================
      case 'share-step-4-kpi-credit':
        return (
          <div className="w-full h-full flex flex-col items-center justify-center p-3 sm:p-5 select-none relative overflow-hidden">
            <div className="w-full max-w-[455px] flex flex-col gap-3">
              <div className="bg-white rounded-2xl p-3 border border-[#F1F3F5] shadow-xs">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#626C77]">
                    Вставка ответного кода от коллеги (в «Ссылка» или Ctrl + V)
                  </span>
                </div>
                <div className="h-8 px-3 rounded-xl bg-[#F4F5F7] border border-[#D5D8DD] flex items-center justify-between text-[11px] text-[#1D2023] font-mono">
                  <span className="truncate">
                    MTS-SAVED-OK::7A91C04E::eyJpdGVtcyI6W3sicnBoIjoiNzk5OTk5OTk5OTci...
                  </span>
                  <Check className="w-4 h-4 text-[#00B956] shrink-0 ml-2 stroke-[2.5]" />
                </div>
              </div>

              <div className="bg-white rounded-2xl shadow-xl border border-[#EBECEF] p-3.5 text-[#1D2023]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-[#F4F5F7] text-[#626C77] flex items-center justify-center shrink-0">
                      <ArrowUpRight className="w-4 h-4 stroke-[2]" />
                    </div>
                    <span className="text-[14px] font-bold text-[#1D2023] font-mts-compact truncate">
                      Бокс: 2 из 3 шт.
                    </span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#F4F5F7] text-[#626C77] shrink-0">
                      Ещё 1 у коллеги
                    </span>
                  </div>
                  <X className="w-4 h-4 text-[#8C95A0] shrink-0" />
                </div>

                <div className="mt-2.5 pl-10 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#626C77] truncate">
                    {returnedPendingDemo
                      ? 'Остаток (1 шт.) возвращён в вашу активную очередь'
                      : '1 шт. ещё у коллеги — можно вернуть себе в работу'}
                  </span>

                  <button
                    type="button"
                    onClick={() => setReturnedPendingDemo((prev) => !prev)}
                    className="h-8 px-3 rounded-xl bg-[#F1F3F5] hover:bg-[#E5E7EB] text-[#1D2023] text-xs font-bold transition-colors flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <span>
                      {returnedPendingDemo ? 'Возвращено ✓' : 'Вернуть 1 в очередь'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="bg-white rounded-2xl p-2.5 border border-[#F1F3F5] shadow-xs">
                  <div className="text-[10px] text-[#626C77]">Сохранение</div>
                  <div className="text-xs font-bold text-[#00B956] mt-0.5">+2 в ваш KPI</div>
                </div>
                <div className="bg-white rounded-2xl p-2.5 border border-[#F1F3F5] shadow-xs">
                  <div className="text-[10px] text-[#626C77]">Список «Номера»</div>
                  <div className="text-xs font-bold text-[#1D2023] mt-0.5">Добавлены автоматически</div>
                </div>
                <div className="bg-white rounded-2xl p-2.5 border border-[#F1F3F5] shadow-xs">
                  <div className="text-[10px] text-[#626C77]">Защита от дублей</div>
                  <div className="text-xs font-bold text-slate-700 mt-0.5">Без задвоений</div>
                </div>
              </div>
            </div>
          </div>
        );

      // =========================================================================
      // БЛОК НАЧАЛЬНОГО ГАЙДА — 1 ЛИСТ: Карточки KPI в 3D
      // =========================================================================
      case 'kpi-3d': {
        const kpiCards = [
          {
            title: 'ЗВОНКИ',
            value: '17',
            unit: 'контактов',
            icon: Phone,
            iconBg: 'bg-blue-50 text-blue-500',
            hasCounter: true,
          },
          {
            title: 'СОХРАНЕНИЕ',
            value: '14',
            unit: 'абонентов',
            icon: UserCheck,
            iconBg: 'bg-emerald-50 text-emerald-600',
            hasCounter: true,
          },
          {
            title: 'КОНВЕРСИЯ',
            value: '82.4%',
            unit: '',
            icon: TrendingUp,
            iconBg: 'bg-red-50 text-[#E30613]',
            hasProgress: true,
          },
          {
            title: 'ОЖИДАНИЕ',
            value: '2',
            unit: 'в очереди',
            icon: Clock,
            iconBg: 'bg-slate-100 text-slate-700',
            subInfo: 'Авто: 1  •  По времени: 1',
          },
        ];

        return (
          <div className="w-full h-full flex flex-col items-center justify-center p-3 sm:p-5 select-none relative overflow-hidden">
            <div
              className="relative w-full max-w-[440px] h-[255px] flex items-center justify-center pt-5"
              style={{ perspective: '1200px' }}
            >
              {kpiCards.map((card, idx) => {
                const isSelected = activeKpiCard === idx;
                const fanX = idx * 68 - 102;
                const fanY = isSelected ? -32 : idx * 2;
                const rotY = -14 + idx * 4;
                const rotX = 3;
                const transZ = (3 - idx) * 16 + (isSelected ? 45 : 0);

                return (
                  <div
                    key={card.title}
                    onClick={() => setActiveKpiCard(idx)}
                    className={`absolute w-[205px] sm:w-[220px] bg-white rounded-2xl p-3 sm:p-3.5 border cursor-pointer transition-all duration-300 ease-out ${
                      isSelected
                        ? 'border-slate-300 shadow-[0_24px_45px_-8px_rgba(0,0,0,0.22)]'
                        : 'border-slate-100 shadow-[0_12px_24px_-6px_rgba(0,0,0,0.12)] hover:border-slate-200'
                    }`}
                    style={{
                      transform: `translate3d(${fanX}px, ${fanY}px, ${transZ}px) rotateY(${rotY}deg) rotateX(${rotX}deg)`,
                      zIndex: isSelected ? 40 : 10 + (3 - idx),
                      transformStyle: 'preserve-3d',
                    }}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[10.5px] font-semibold text-slate-700 tracking-wider">
                        {card.title}
                      </span>
                      <div
                        className={`w-6 h-6 rounded-full flex items-center justify-center ${card.iconBg}`}
                      >
                        <card.icon className="w-3.5 h-3.5" />
                      </div>
                    </div>

                    <div className="flex items-baseline gap-1 my-0.5">
                      <span className="text-2xl sm:text-[26px] font-normal text-slate-900 tracking-tight">
                        {card.value}
                      </span>
                      {card.unit && (
                        <span className="text-[10px] font-normal text-slate-500">
                          {card.unit}
                        </span>
                      )}
                    </div>

                    {card.hasCounter && (
                      <div className="flex items-center justify-end gap-1 mt-2 pt-1 border-t border-slate-50">
                        <span className="w-4 h-4 rounded-md bg-slate-100 text-slate-500 flex items-center justify-center text-[10px]">
                          -
                        </span>
                        <span className="w-4 h-4 rounded-md bg-blue-50 text-blue-600 flex items-center justify-center text-[10px] font-medium">
                          +
                        </span>
                      </div>
                    )}

                    {card.hasProgress && (
                      <div className="mt-2.5 pt-1">
                        <div className="w-full h-1 bg-slate-100 rounded-full overflow-hidden">
                          <div className="w-[82%] h-full bg-[#E30613] rounded-full" />
                        </div>
                      </div>
                    )}

                    {card.subInfo && (
                      <div className="mt-2 pt-1 text-[9.5px] font-normal text-slate-500 flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                        <span className="truncate">{card.subInfo}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-3 flex items-center gap-2 bg-white/90 backdrop-blur-xs px-3.5 py-1.5 rounded-xl shadow-xs text-xs font-normal text-slate-600 border border-slate-200/60">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>
                Все 4 блока видны сразу и обновляются в реальном времени при каждом действии
              </span>
            </div>
          </div>
        );
      }

      // =========================================================================
      // БЛОК НАЧАЛЬНОГО ГАЙДА — 2 ЛИСТ: Разворот списка номеров
      // =========================================================================
      case 'numbers-registry':
        return (
          <div className="w-full h-full flex flex-col items-center justify-center p-3 sm:p-5 select-none relative overflow-hidden">
            <div className="w-full max-w-[430px] flex flex-col gap-2">
              <div
                onClick={() => setSheet2Expanded(!sheet2Expanded)}
                className="cursor-pointer transition-transform active:scale-[0.99] select-none"
                title="Нажмите для переключения разворота"
              >
                <div className="bg-white rounded-2xl shadow-md border border-slate-200/60 p-2 sm:p-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1 px-2.5 py-1 bg-slate-50 hover:bg-slate-100 rounded-xl text-xs font-medium text-slate-700 transition-colors">
                      <UserCheck className="w-3.5 h-3.5 text-slate-500" />
                      <span>Номера</span>
                      <ChevronRight
                        className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-500 ${
                          sheet2Expanded ? 'rotate-90' : 'rotate-0'
                        }`}
                      />
                    </div>
                    <div className="text-xs text-slate-400 font-normal flex items-center gap-1.5 pl-1">
                      <Phone className="w-3.5 h-3.5 text-slate-400" />
                      <span>Введите номер абонента</span>
                    </div>
                  </div>
                  <div className="w-8 h-8 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-center text-slate-700">
                    <Check className="w-4 h-4" />
                  </div>
                </div>
              </div>

              <div
                className={`transition-all duration-700 cubic-bezier(0.16, 1, 0.3, 1) overflow-hidden ${
                  sheet2Expanded
                    ? 'max-h-[225px] opacity-100 translate-y-0 scale-100'
                    : 'max-h-0 opacity-0 -translate-y-3 scale-98 pointer-events-none'
                }`}
              >
                <div className="rounded-2xl overflow-hidden shadow-xl border border-slate-200/70 max-h-[190px] relative bg-white">
                  <img
                    src="assets/aistudio/image_e3a02193.png"
                    alt="Таблица сохраненных номеров"
                    className="w-full h-[190px] object-cover object-top"
                  />
                </div>
              </div>
            </div>

            <div className="mt-3 text-[11px] font-normal text-slate-500 bg-white/85 backdrop-blur-xs px-3 py-1 rounded-xl shadow-xs border border-slate-200/50">
              Сохраненные номера автоматически вносятся в реестр и доступны для копирования в 1 клик
            </div>
          </div>
        );

      // =========================================================================
      // БЛОК НАЧАЛЬНОГО ГАЙДА — 3 ЛИСТ: Карточка клиента
      // =========================================================================
      case 'client-card-3d':
        return (
          <div className="w-full h-full flex flex-col items-center justify-center p-3 sm:p-5 select-none relative overflow-hidden">
            <div className="w-full max-w-[440px] bg-white rounded-2xl sm:rounded-3xl shadow-[0_16px_36px_-8px_rgba(0,0,0,0.16)] border border-slate-200/70 p-3.5 sm:p-4 text-slate-900">
              <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-slate-100">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs sm:text-[13px] font-semibold text-slate-900">
                    Карта клиента
                  </span>
                  <Info className="w-3.5 h-3.5 text-slate-400" />
                </div>
                <div className="text-[11px] font-normal text-slate-500 flex items-center gap-1">
                  <Clock className="w-3 h-3 text-slate-400" />
                  <span>Время клиента: 17:58</span>
                </div>
              </div>

              <div className="grid grid-cols-12 gap-2 text-xs">
                <div className="col-span-5">
                  <div className="text-[9.5px] uppercase font-semibold text-slate-500 mb-0.5">
                    Ссылка
                  </div>
                  <div className="bg-slate-50 border border-slate-200/80 rounded-xl px-2 py-1.5 text-[11px] text-slate-400 truncate flex items-center justify-between">
                    <span className="truncate">https://crm.mts.ru/leads/...</span>
                    <Copy className="w-3 h-3 text-blue-500 shrink-0 ml-1" />
                  </div>
                </div>

                <div className="col-span-7">
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="text-[9.5px] uppercase font-semibold text-slate-500">
                      Телефон
                    </span>
                    <div className="inline-flex items-center rounded-md bg-[#F4F5F7] p-0.5 border border-[#E4E7EC]">
                      <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-white text-[#1D2023] shadow-2xs">
                        Авто
                      </span>
                      <span className="px-1.5 py-0.2 rounded text-[9px] font-bold text-[#626C77]">
                        По времени
                      </span>
                    </div>
                  </div>
                  <div className="bg-slate-50 border border-slate-200/80 rounded-xl px-2 py-1.5 text-[11px] font-mono text-slate-800">
                    +7 (912) 000-00-00
                  </div>
                </div>

                <div className="col-span-12 flex items-center gap-2">
                  <div className="flex-1 bg-slate-50 border border-slate-200/80 rounded-xl px-2.5 py-1 text-[11px] text-slate-600">
                    г. Москва, Самара...
                  </div>
                  <span className="text-[10px] text-slate-400">Частые:</span>
                  <span className="px-2 py-0.5 bg-slate-100 rounded-lg text-[10px] font-medium text-slate-700">
                    Омск
                  </span>
                </div>

                <div className="col-span-12">
                  <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-2 relative text-[11px] text-slate-400">
                    <span>Причина ухода, скидка, тариф, пожелания клиента...</span>
                    <Star className="w-3.5 h-3.5 text-slate-400 absolute bottom-1.5 right-2" />
                  </div>
                </div>

                <div className="col-span-12 flex items-center justify-between pt-1">
                  <button
                    type="button"
                    className="px-3.5 py-1.5 rounded-full bg-[#F5F6F8] text-[#1D2023] text-[11px] font-bold flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3 h-3 text-slate-500" />
                    <span>Когда перезвонить ?</span>
                  </button>

                  <button
                    type="button"
                    className="px-5 py-1.5 rounded-full bg-[#FF0023] text-white text-[11px] font-bold tracking-wide shadow-xs flex items-center justify-center"
                  >
                    <span>ЗАПИСАТЬ</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="w-full max-w-[440px] mt-2.5 grid grid-cols-3 gap-2">
              <div className="bg-white rounded-xl shadow-xs border border-slate-200/70 p-2 flex flex-col items-center justify-center text-center">
                <span className="text-[11px] font-medium text-slate-800">Регион & Время</span>
                <span className="text-[10px] font-normal text-slate-500 flex items-center gap-1 mt-0.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                  <span>Автоматически</span>
                </span>
              </div>

              <div className="bg-white rounded-xl shadow-xs border border-slate-200/70 p-2 flex flex-col items-center justify-center text-center">
                <span className="text-[11px] font-medium text-slate-800">Быстрые заметки</span>
                <span className="text-[10px] font-normal text-slate-500 flex items-center gap-1 mt-0.5">
                  <Star className="w-3 h-3 text-amber-500 fill-amber-500 shrink-0" />
                  <span>В Избранное</span>
                </span>
              </div>

              <div className="bg-white rounded-xl shadow-xs border border-slate-200/70 p-2 flex flex-col items-center justify-center text-center">
                <span className="text-[11px] font-medium text-slate-800">Умный перезвон</span>
                <span className="text-[10px] font-normal text-slate-500 flex items-center gap-1 mt-0.5">
                  <RotateCcw className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                  <span>Настрой 1 раз</span>
                </span>
              </div>
            </div>
          </div>
        );

      // =========================================================================
      // БЛОК НАЧАЛЬНОГО ГАЙДА — 4 ЛИСТ: Напоминания
      // =========================================================================
      case 'reminders-control':
        return (
          <div className="w-full h-full flex flex-col items-center justify-center p-3 sm:p-5 select-none relative overflow-hidden">
            <div className="w-full max-w-[370px] flex flex-col gap-3.5">
              <div className="bg-white rounded-2xl shadow-xl border border-[#EBECEF] p-3.5 text-[#1D2023] relative overflow-hidden">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-[#FFF0F2] text-[#FF0023] flex items-center justify-center shrink-0">
                      <Bell className="w-4 h-4 text-[#FF0023]" />
                    </div>
                    <span className="text-[15px] font-bold text-[#1D2023] font-mts-compact tracking-wide whitespace-nowrap">
                      +7 (921) 987-65-43
                    </span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FFF0F2] text-[#FF0023] shrink-0">
                      Попытка 1/3
                    </span>
                  </div>

                  <span className="text-[#8C95A0] w-7 h-7 rounded-full flex items-center justify-center shrink-0">
                    <X className="w-4 h-4" />
                  </span>
                </div>

                <div className="mt-2.5 pl-10 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#626C77] truncate">
                    г. Санкт-Петербург и Ленинградская область
                  </span>

                  <div className="h-8 px-3.5 rounded-full bg-[#F5F6F8] text-[#1D2023] text-xs font-bold flex items-center gap-1.5 shrink-0">
                    <span>К карточке</span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#00B956] animate-arrow-pingpong shrink-0" />
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-2xl shadow-xl border border-[#EBECEF] p-3.5 text-[#1D2023] relative overflow-hidden">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-[#FFF0F2] text-[#FF0023] flex items-center justify-center shrink-0">
                      <Bell className="w-4 h-4 text-[#FF0023]" />
                    </div>
                    <span className="text-[15px] font-bold text-[#1D2023] font-mts-compact tracking-wide whitespace-nowrap">
                      +7 (916) 123-45-67
                    </span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FFF0F2] text-[#FF0023] shrink-0">
                      Попытка 2/3
                    </span>
                  </div>

                  <span className="text-[#8C95A0] w-7 h-7 rounded-full flex items-center justify-center shrink-0">
                    <X className="w-4 h-4" />
                  </span>
                </div>

                <div className="mt-2.5 pl-10 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#626C77] truncate">
                    г. Москва и Московская область
                  </span>

                  <div className="h-8 px-3.5 rounded-full bg-[#F5F6F8] text-[#1D2023] text-xs font-bold flex items-center gap-1.5 shrink-0">
                    <span>К карточке</span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#00B956] animate-arrow-pingpong shrink-0" />
                  </div>
                </div>
              </div>
            </div>

            <div className="relative mt-3">
              <button
                type="button"
                onMouseEnter={() => setShowReminderTooltip(true)}
                onMouseLeave={() => setShowReminderTooltip(false)}
                onClick={() => setShowReminderTooltip((prev) => !prev)}
                className="inline-flex items-center gap-2 bg-white/95 hover:bg-white px-3.5 py-1.5 rounded-xl shadow-xs text-xs font-normal text-slate-700 border border-slate-200/70 hover:border-amber-300 transition-all cursor-pointer select-none"
              >
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
                <span>Можно настроить напоминания под себя</span>
              </button>

              {showReminderTooltip && (
                <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-[320px] sm:w-[350px] bg-slate-900/95 backdrop-blur-md text-white p-3 sm:p-3.5 rounded-2xl shadow-2xl text-[11.5px] leading-relaxed z-30 animate-in fade-in slide-in-from-bottom-2 duration-150 border border-slate-700/60">
                  <div className="font-semibold text-amber-400 flex items-center gap-1.5 mb-1.5 text-xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                    <span>Тройной контроль напоминаний</span>
                  </div>
                  <div className="text-slate-200 font-normal space-y-1">
                    <div>
                      • <span className="text-white font-medium">Экранный Push:</span> всплывает поверх всех окон ПК, даже если программа свернута.
                    </div>
                    <div>
                      • <span className="text-white font-medium">Звук:</span> легкий звуковой сигнал привлекает внимание оператора.
                    </div>
                    <div>
                      • <span className="text-white font-medium">Индикатор:</span> мигающая оранжевая точка в очереди звонков.
                    </div>
                  </div>
                  <div className="mt-2 pt-1.5 border-t border-slate-800 text-[10.5px] text-slate-400">
                    💡 Все оповещения и интервалы можно настроить или отключить в Настройках ⚙️
                  </div>
                </div>
              )}
            </div>
          </div>
        );

      // =========================================================================
      // БЛОК НАЧАЛЬНОГО ГАЙДА — 5 ЛИСТ: Полная автоматизация
      // =========================================================================
      case 'full-automation':
        return (
          <div className="w-full h-full flex flex-col items-center justify-center p-3 sm:p-5 select-none relative overflow-hidden">
            <div className="w-full max-w-[440px] flex flex-col items-center gap-3">
              <div className="w-full bg-white rounded-2xl p-3 sm:p-3.5 shadow-md border border-slate-200/70 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                    <UserCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs sm:text-[13px] font-mono font-medium text-slate-900">
                      +7 (921) 987-65-43
                    </div>
                    <div className="text-[10.5px] text-slate-500 font-normal">
                      Санкт-Петербург • Перезвон успешен
                    </div>
                  </div>
                </div>

                <div className="px-4 py-1.5 rounded-full bg-[#00B956] text-white text-xs font-bold shadow-xs flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>Сохранен</span>
                </div>
              </div>

              <div className="w-full bg-white rounded-2xl p-3 shadow-md border border-slate-100 flex flex-col gap-2">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                    <div className="text-[10px] font-normal text-slate-500">Журнал</div>
                    <div className="text-xs font-semibold text-slate-800 mt-0.5">+1 в таблицу</div>
                  </div>
                  <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                    <div className="text-[10px] font-normal text-slate-500">Звонки</div>
                    <div className="text-xs font-semibold text-slate-900 mt-0.5">+1 контакт</div>
                  </div>
                  <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                    <div className="text-[10px] font-normal text-slate-500">Сохранения</div>
                    <div className="text-xs font-semibold text-emerald-700 mt-0.5">+1 абонент</div>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-3 text-center">
              <div className="text-xs sm:text-[12.5px] font-semibold text-slate-800 tracking-wider uppercase">
                ВСЁ СИНХРОНИЗИРОВАНО В РЕАЛЬНОМ ВРЕМЕНИ
              </div>
              <div className="text-[11px] font-normal text-slate-500 mt-0.5">
                Конверсия пересчитывается автоматически — оператор работает только с клиентом
              </div>
            </div>
          </div>
        );

      // =========================================================================
      // БЛОК НАЧАЛЬНОГО ГАЙДА — 6 ЛИСТ: Поддержка и предложения
      // =========================================================================
      case 'support-updates':
        return (
          <div className="w-full h-full flex flex-col items-center justify-center p-3 sm:p-5 select-none relative overflow-hidden">
            <div className="w-full max-w-[430px] bg-white rounded-3xl shadow-xl border border-slate-100 p-5 sm:p-6 flex flex-col gap-3.5">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-red-50 text-[#E30613] flex items-center justify-center">
                    <Mail className="w-4 h-4 text-[#E30613]" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      Обратная связь и предложения
                    </div>
                    <div className="text-[11px] font-normal text-slate-500">
                      Команда разработки МТС
                    </div>
                  </div>
                </div>
                <span className="text-[10.5px] font-medium text-[#E30613] bg-red-50 px-2.5 py-0.5 rounded-full">
                  МТС
                </span>
              </div>

              <p className="text-xs font-normal text-slate-600 leading-relaxed">
                Мы непрерывно следим за стабильностью работы программы, собираем пожелания операторов и офисных коллег и регулярно выпускаем обновления.
              </p>

              <div className="flex items-center justify-between bg-slate-50 rounded-2xl p-2.5 px-3 border border-slate-200/80">
                <div className="flex items-center gap-2 font-mono text-xs font-medium text-slate-800">
                  <Mail className="w-3.5 h-3.5 text-slate-400" />
                  <span>{FEEDBACK_CONTACT.email}</span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleCopyEmail}
                    className="px-3.5 py-1 rounded-full bg-[#FF0023] hover:bg-[#E30613] active:scale-95 text-white text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer shadow-xs"
                    title="Скопировать почту в буфер"
                  >
                    {copiedEmail ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedEmail ? 'Скопировано' : 'Копировать'}</span>
                  </button>
                </div>
              </div>

              <div className="bg-slate-50/70 rounded-2xl p-3 border border-slate-100 text-xs font-normal text-slate-600 flex items-start gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[#E30613] shrink-0 mt-1.5" />
                <span>
                  Также вы можете передавать любые идеи напрямую{' '}
                  <span className="font-semibold text-slate-800">своему ВС / РГ</span> или руководителю смены.
                </span>
              </div>
            </div>
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center p-3 sm:p-6 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
      {/* Сцена стопки блоков обновлений */}
      <div
        className="relative w-full max-w-[940px] h-[540px] max-h-[84vh] flex items-center justify-center"
        style={{ perspective: '1600px' }}
      >
        {GUIDE_BLOCKS.map((block, bIdx) => {
          const isCurrent = bIdx === activeBlockIndex;
          const isLeavingLeft = bIdx === leavingBlockIndex;
          const blockSlideIdx = slideIndices[bIdx] ?? 0;
          const blockSteps = block.steps;
          const blockStep = blockSteps[blockSlideIdx] || blockSteps[0];
          const isFirst = blockSlideIdx === 0;
          const isLast = blockSlideIdx === blockSteps.length - 1;
          const isBlockCoverVisible = Boolean(block.hasCover && coverVisibleByBlock[bIdx]);
          const stackOffset = (bIdx - activeBlockIndex + GUIDE_BLOCKS.length) % GUIDE_BLOCKS.length;

          let transformStr = 'translate3d(106px, 24px, -120px) scale(0.90)';
          let zIdx = 10;
          let opacityVal = 0.92;

          if (isCurrent) {
            transformStr = 'translate3d(0px, 0px, 0px) scale(1)';
            zIdx = 30;
            opacityVal = 1;
          } else if (isLeavingLeft) {
            transformStr = 'translate3d(-112%, 10px, -80px) scale(0.93) rotate(-1.5deg)';
            zIdx = 40;
            opacityVal = 0;
          } else if (stackOffset === 1) {
            transformStr = 'translate3d(58px, 12px, -60px) scale(0.95)';
            zIdx = 20;
            opacityVal = 0.96;
          }

          return (
            <div
              key={block.id}
              onClick={() => {
                if (!isCurrent && !isLeavingLeft) {
                  switchToBlock(bIdx, 0);
                }
              }}
              style={{
                transform: transformStr,
                zIndex: zIdx,
                opacity: opacityVal,
                transition:
                  'transform 520ms cubic-bezier(0.22, 1, 0.36, 1), opacity 420ms ease-out',
              }}
              className={`absolute inset-0 bg-white rounded-[32px] sm:rounded-[36px] shadow-[0_24px_60px_rgba(0,0,0,0.32)] overflow-hidden flex flex-col md:flex-row border border-slate-200/80 ${
                !isCurrent && !isLeavingLeft ? 'cursor-pointer hover:border-slate-300 group' : ''
              } ${isLeavingLeft ? 'pointer-events-none' : ''}`}
              title={!isCurrent ? `Переключить на блок: ${block.title}` : undefined}
            >
              {/* ОБЛОЖКА БЛОКА ОБНОВЛЕНИЯ (при нажатии в любое место или перетаскивании за 3 точки снизу плавно уезжает ВВЕРХ) */}
              {block.hasCover && (
                <div
                  onPointerDown={handleCoverPointerDown}
                  onPointerMove={handleCoverPointerMove}
                  onPointerUp={(e) => handleCoverPointerUp(bIdx, e)}
                  onPointerCancel={(e) => handleCoverPointerUp(bIdx, e)}
                  style={{
                    transform: isBlockCoverVisible
                      ? `translate3d(0, ${coverDragY}px, 0)`
                      : 'translate3d(0, -105%, 0)',
                    transition: isDraggingCover
                      ? 'none'
                      : 'transform 560ms cubic-bezier(0.22, 1, 0.36, 1)',
                    backgroundColor: block.coverBg || '#EFF2F5',
                  }}
                  className={`absolute inset-0 z-40 rounded-[32px] sm:rounded-[36px] overflow-hidden select-none cursor-pointer flex flex-col justify-between p-7 sm:p-10 ${
                    !isBlockCoverVisible ? 'pointer-events-none' : ''
                  }`}
                >
                  {/* Полноэкранный фоновый арт для обложки v3.0.0 на всю площадь шторки */}
                  {block.coverImageKey !== 'v2_8' && !coverImgError && (
                    <div className="absolute inset-0 z-0 pointer-events-none select-none overflow-hidden">
                      <img
                        src="assets/aistudio/fca4fde1-1ff6-44db-87c0-54c661c7e1a5_f0a375a4.webp"
                        alt="Обложка обновления v3.0.0 Рабочее пространство 3.0"
                        referrerPolicy="no-referrer"
                        draggable={false}
                        onError={() => setCoverImgError(true)}
                        className="w-full h-full object-cover object-center"
                      />
                      <div className="absolute inset-0 bg-gradient-to-r from-[#EFF2F5]/92 via-[#EFF2F5]/45 to-transparent" />
                    </div>
                  )}

                  {/* Верхняя строка обложки: бейдж */}
                  <div className="relative z-20 flex items-center justify-between">
                    <div className="inline-flex items-center">
                      <span
                        className={`text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full shadow-xs ${
                          block.isNew
                            ? 'bg-[#E30613] text-white'
                            : 'bg-[#1D2023] text-white'
                        }`}
                      >
                        {block.badgeText || (block.isNew ? 'BETA' : block.versionTag)}
                      </span>
                    </div>
                  </div>

                  {/* Основная часть обложки: слева типографика, справа — 3D-иллюстрация (для v2.8.0) */}
                  <div className="relative z-10 flex-1 flex flex-col md:flex-row items-center justify-between gap-4 my-auto">
                    {/* Левая текстовая колонка */}
                    <div className="w-full md:w-[44%] shrink-0 z-20 pr-2">
                      <div className="font-mts-wide text-sm sm:text-[15px] font-medium text-[#626C77] tracking-wide mb-2 flex items-baseline gap-2">
                        <span>обновление</span>
                        {block.versionTag && (
                          <span className="font-mts-wide font-semibold text-[#626C77] tabular-nums">
                            {block.versionTag}
                          </span>
                        )}
                      </div>
                      <h1 className="font-mts-wide text-2xl sm:text-[34px] font-bold text-[#1D2023] leading-[1.14] tracking-tight">
                        {block.coverTitle || block.title}
                      </h1>
                    </div>

                    {/* Правая колонка с 3D-иллюстрацией (только для v2.8.0 или fallback при ошибке v3.0.0) */}
                    {block.coverImageKey === 'v2_8' ? (
                      <div className="w-full md:w-[56%] h-[320px] sm:h-[370px] flex items-center justify-end pointer-events-none select-none">
                        <img
                          src="assets/aistudio/image__60__92681f93.png"
                          alt="Обложка обновления v2.8.0"
                          referrerPolicy="no-referrer"
                          draggable={false}
                          className="w-full h-full max-w-[490px] object-contain object-right pointer-events-none select-none"
                        />
                      </div>
                    ) : coverImgError ? (
                      <div className="w-full md:w-[56%] h-[320px] sm:h-[370px] flex items-center justify-end pointer-events-none select-none">
                        <div className="w-[340px] h-[240px] rounded-3xl bg-white/80 border border-[#E2E8F0] flex flex-col items-center justify-center gap-2 text-[#626C77] shadow-sm">
                          <ShieldCheck className="w-10 h-10 text-[#E30613]" />
                          <span className="text-xs font-bold text-[#1D2023]">v3.0.0 BETA</span>
                        </div>
                      </div>
                    ) : null}
                  </div>

                  {/* Нижний индикатор: 3 точки посередине, за которые можно потянуть вверх или кликнуть */}
                  <div className="relative z-20 flex flex-col items-center justify-center pt-1">
                    <div
                      className="group/dots px-5 py-2.5 rounded-full bg-white/85 hover:bg-white backdrop-blur-md shadow-md border border-slate-200/80 flex items-center gap-2 transition-all active:scale-95"
                      title="Потяните вверх или нажмите, чтобы открыть блок"
                    >
                      <span className="w-2 h-2 rounded-full bg-[#626C77] group-hover/dots:bg-[#1D2023] transition-colors" />
                      <span className="w-2 h-2 rounded-full bg-[#626C77] group-hover/dots:bg-[#1D2023] transition-colors" />
                      <span className="w-2 h-2 rounded-full bg-[#626C77] group-hover/dots:bg-[#1D2023] transition-colors" />
                    </div>
                  </div>
                </div>
              )}

              {/* Корешок-превью для карточек, стоящих позади активной */}
              {!isCurrent && !isLeavingLeft && (
                <div className="hidden lg:flex absolute right-0 top-0 bottom-0 w-[68px] bg-white/95 group-hover:bg-slate-50/90 border-l border-slate-100 z-40 flex-col items-center justify-between py-7 select-none transition-colors">
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center shadow-2xs ${
                      block.isNew
                        ? 'bg-[#FFF0F2] text-[#E30613]'
                        : block.hasCover
                        ? 'bg-slate-100 text-[#1D2023]'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {block.isNew ? (
                      <Users className="w-4 h-4" />
                    ) : block.coverImageKey === 'v2_8' ? (
                      <Share2 className="w-4 h-4" />
                    ) : (
                      <BookOpen className="w-4 h-4" />
                    )}
                  </div>

                  <div className="flex flex-col items-center gap-2">
                    {block.badgeText && (
                      <span
                        className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full ${
                          block.isNew
                            ? 'bg-[#E30613] text-white'
                            : 'bg-[#1D2023] text-white'
                        }`}
                      >
                        {block.badgeText}
                      </span>
                    )}
                    <span
                      className="text-[11px] font-semibold tracking-wide whitespace-nowrap text-slate-500 group-hover:text-slate-900"
                      style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
                    >
                      {block.title}
                    </span>
                  </div>

                  <div className="text-[10px] font-semibold text-slate-500 bg-slate-100 px-2 py-1 rounded-full tabular-nums">
                    {block.steps.length} л.
                  </div>
                </div>
              )}

              {/* Кнопка закрытия (всегда поверх, в том числе поверх обложки) */}
              {isCurrent && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleClose();
                  }}
                  className="absolute top-4 right-4 sm:top-5 sm:right-5 w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white shadow-md border border-slate-200/80 flex items-center justify-center text-slate-600 hover:text-slate-900 hover:bg-slate-50 active:scale-95 transition-all z-50 cursor-pointer"
                  title="Закрыть руководство"
                >
                  <X className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2]" />
                </button>
              )}

              {/* Левая колонка: текст и навигация внутри блока */}
              <div className="w-full md:w-[44%] bg-white p-6 sm:p-8 flex flex-col justify-between shrink-0 h-full overflow-hidden z-10 select-none">
                <div className="overflow-y-auto pr-1">
                  {/* Бейдж BETA / v2.8.0 + версия обновления */}
                  {blockStep.badgeText || blockStep.isNew ? (
                    <div className="inline-flex items-center gap-2.5 mb-2.5">
                      <span
                        className={`text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full shadow-2xs ${
                          blockStep.isNew
                            ? 'bg-[#E30613] text-white'
                            : 'bg-[#1D2023] text-white'
                        }`}
                      >
                        {blockStep.badgeText || 'BETA'}
                      </span>
                      {blockStep.versionTag && (
                        <span className="text-xs font-medium text-[#626C77] tabular-nums">
                          обновление {blockStep.versionTag}
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="inline-flex items-center gap-2 mb-2.5">
                      <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-semibold">
                        {block.title}
                      </span>
                    </div>
                  )}

                  {/* Заголовок */}
                  <h2 className="text-xl sm:text-2xl font-semibold text-slate-900 leading-[1.25] tracking-tight mb-2.5">
                    {blockStep.title}
                  </h2>

                  {/* Описание */}
                  <p className="text-[13px] sm:text-[13.5px] text-slate-600 leading-relaxed font-normal mb-3.5">
                    {blockStep.description}
                  </p>

                  {/* Буллиты */}
                  {blockStep.bullets && (
                    <ul className="space-y-1.5 pt-0.5">
                      {blockStep.bullets.map((bullet, idx) => (
                        <li
                          key={idx}
                          className="flex items-start gap-2 text-[12px] sm:text-[12.5px] text-slate-600 font-normal leading-snug"
                        >
                          <div className="w-4 h-4 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center shrink-0 mt-0.5">
                            <Check className="w-2.5 h-2.5 text-slate-700 stroke-[2.5]" />
                          </div>
                          <span>{bullet}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Нижняя панель навигации внутри текущего блока */}
                <div className="shrink-0 pt-4 mt-auto border-t border-slate-100 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!isFirst) {
                          setSlideIndices((prev) => ({
                            ...prev,
                            [bIdx]: blockSlideIdx - 1,
                          }));
                        } else if (block.hasCover) {
                          // Если на 1-м слайде нажать назад — можно снова опустить обложку
                          setCoverVisibleByBlock((prev) => ({ ...prev, [bIdx]: true }));
                        }
                      }}
                      disabled={isFirst && !block.hasCover}
                      className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-95 disabled:opacity-30 disabled:pointer-events-none flex items-center justify-center text-slate-700 transition-all cursor-pointer"
                      title={
                        isFirst && block.hasCover
                          ? 'Вернуться к обложке обновления'
                          : 'Предыдущий слайд (стрелка влево)'
                      }
                    >
                      <ChevronLeft className="w-5 h-5 stroke-[2]" />
                    </button>

                    <span className="text-xs sm:text-sm font-medium text-slate-700 px-2 select-none tabular-nums">
                      {blockSlideIdx + 1} из {blockSteps.length}
                    </span>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!isLast) {
                          setSlideIndices((prev) => ({
                            ...prev,
                            [bIdx]: blockSlideIdx + 1,
                          }));
                        } else {
                          handleClose();
                        }
                      }}
                      className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-95 flex items-center justify-center text-slate-700 transition-all cursor-pointer"
                      title={isLast ? 'Завершить просмотр' : 'Следующий слайд (стрелка вправо)'}
                    >
                      {isLast ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 stroke-[2]" />
                      ) : (
                        <ChevronRight className="w-5 h-5 stroke-[2]" />
                      )}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleClose();
                    }}
                    className="text-xs font-normal text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
                  >
                    Закрыть
                  </button>
                </div>
              </div>

              {/* Правая колонка с интерактивной демонстрацией */}
              <div className="w-full md:w-[56%] bg-[#F4F5F7] relative flex items-center justify-center p-3 sm:p-5 overflow-hidden">
                {renderStepVisual(blockStep)}
              </div>
            </div>
          );
        })}
      </div>

      {/* Нижний переключатель БЛОКОВ: быстрый доступ ко всем презентациям обновлений и гайду */}
      <div className="mt-4 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-black/50 backdrop-blur-xs shadow-lg">
        {GUIDE_BLOCKS.map((block, bIdx) => {
          const isBlockActive = bIdx === activeBlockIndex;
          return (
            <button
              key={block.id}
              type="button"
              onClick={() => switchToBlock(bIdx, 0)}
              title={`${block.title} (${block.steps.length} слайдов)`}
              className={`px-3 py-1 rounded-full text-[11px] font-bold transition-all duration-300 cursor-pointer flex items-center gap-1.5 ${
                isBlockActive
                  ? block.isNew
                    ? 'bg-[#E30613] text-white shadow-xs'
                    : 'bg-white text-[#1D2023] shadow-xs'
                  : 'text-white/80 hover:text-white hover:bg-white/15'
              }`}
            >
              <span>{block.shortLabel}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
