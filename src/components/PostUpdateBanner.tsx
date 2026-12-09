import React from 'react';
import { X, ArrowRight } from 'lucide-react';
import { CURRENT_APP_VERSION, CURRENT_RELEASE_DATE } from '../utils/updateManager';

interface PostUpdateBannerProps {
  isOpen: boolean;
  onDismiss: () => void;
  onOpenShowcase?: () => void;
}

const RELEASE_SUMMARY: string[] = [
  'Единые роли: Руководитель Группы, Ведущий специалист и Эксперт с автопривязкой подгруппы',
  'Обмен карточками клиентов и условиями конкурентов напрямую по локальной сети',
  'Статистика группы с порогами «Штат / Стажёры» и ночным антифродом с 00:00 до 07:00 МСК',
  'Условия конкурентов: боковая панель, выносное окно поверх программ и пересылка коллегам',
  'Умная «Капля» с автосворачиванием и настройкой анимации (Автоцикл, Орбиты, Откл)',
  'Выносные «Калька» и «Таймер Ready» поверх любых рабочих окон УРМ',
];

export const PostUpdateBanner: React.FC<PostUpdateBannerProps> = ({
  isOpen,
  onDismiss,
  onOpenShowcase,
}) => {
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onDismiss}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-3xl max-w-md w-full p-6 border border-[#EBECEF] shadow-2xl space-y-4 animate-in zoom-in-95 duration-150"
      >
        {/* Шапка окна */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-2 mb-1.5">
              <span className="bg-[#E30613] text-white text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full">
                BETA
              </span>
              <span className="text-xs font-semibold text-[#626C77] tabular-nums">
                обновление v{CURRENT_APP_VERSION}
              </span>
            </div>
            <h2 className="text-lg font-bold text-[#1D2023] font-mts-extended leading-snug">
              Единая сеть и роли
            </h2>
            <p className="text-xs text-[#626C77] mt-0.5">
              Сводка изменений от {CURRENT_RELEASE_DATE}
            </p>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            title="Закрыть"
            className="w-8 h-8 rounded-full bg-[#F4F5F7] hover:bg-[#E4E7EC] text-[#626C77] hover:text-[#1D2023] flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Короткая сводка списком */}
        <ul className="space-y-2.5 py-2 border-y border-[#F1F3F5]">
          {RELEASE_SUMMARY.map((point) => (
            <li key={point} className="flex items-start gap-2.5 text-xs text-[#1D2023] leading-relaxed">
              <span className="w-1.5 h-1.5 rounded-full bg-[#E30613] mt-1.5 shrink-0" />
              <span>{point}</span>
            </li>
          ))}
        </ul>

        {/* Кнопки действий */}
        <div className="flex items-center gap-2.5">
          {onOpenShowcase && (
            <button
              type="button"
              onClick={onOpenShowcase}
              className="flex-1 h-10 rounded-full bg-[#E30613] hover:bg-[#C90510] active:scale-[0.99] text-white text-xs font-bold uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-1.5"
            >
              <span>Обзор обновления</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            className={`${
              onOpenShowcase ? 'px-5 bg-[#F4F5F7] hover:bg-[#E4E7EC] text-[#1D2023]' : 'w-full bg-[#1D2023] hover:bg-[#2F3338] text-white'
            } h-10 rounded-full text-xs font-bold uppercase tracking-wider transition-all cursor-pointer active:scale-[0.99]`}
          >
            Закрыть
          </button>
        </div>
      </div>
    </div>
  );
};
