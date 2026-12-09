import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check } from 'lucide-react';

export interface MtsDropdownOption {
  value: string;
  label: string;
  hint?: string;
}

interface MtsDropdownSelectProps {
  value: string;
  options: MtsDropdownOption[];
  onChange: (nextValue: string) => void;
  minWidthClass?: string;
  className?: string;
  ariaLabel?: string;
  disabled?: boolean;
  compact?: boolean;
}

interface DropdownCoords {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
}

export const MtsDropdownSelect: React.FC<MtsDropdownSelectProps> = ({
  value,
  options,
  onChange,
  minWidthClass = 'min-w-[160px]',
  className = '',
  ariaLabel,
  disabled = false,
  compact = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState<DropdownCoords | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const updatePosition = useCallback(() => {
    if (!buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight) {
      setIsOpen(false);
      return;
    }

    const width = Math.max(rect.width, 200);
    const maxLeft = Math.max(12, window.innerWidth - width - 12);
    const left = Math.min(Math.max(12, rect.left), maxLeft);
    const spaceBelow = Math.max(80, window.innerHeight - rect.bottom - 12);
    const spaceAbove = Math.max(80, rect.top - 12);
    const estimatedHeight = Math.min(240, Math.max(1, options.length) * 42 + 16);
    const openUpward = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;

    if (openUpward) {
      setCoords({
        bottom: window.innerHeight - rect.top + 6,
        left,
        width,
        maxHeight: Math.min(240, spaceAbove),
      });
    } else {
      setCoords({
        top: rect.bottom + 6,
        left,
        width,
        maxHeight: Math.min(240, spaceBelow),
      });
    }
  }, [options.length]);

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        buttonRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    };

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };

    const handleScroll = (e: Event) => {
      if (e.target instanceof Node && menuRef.current?.contains(e.target)) {
        return;
      }
      updatePosition();
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [isOpen, updatePosition]);

  const activeOption = options.find((o) => o.value === value) || options[0];

  const handleToggle = () => {
    if (disabled) return;
    if (!isOpen) {
      updatePosition();
      setIsOpen(true);
    } else {
      setIsOpen(false);
    }
  };

  return (
    <div className={`relative ${minWidthClass} ${className} font-mts-compact`}>
      <button
        ref={buttonRef}
        type="button"
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={handleToggle}
        className={`w-full ${
          compact ? 'h-8 px-2.5 text-[11px] rounded-xl' : 'h-9 px-3.5 text-xs rounded-xl'
        } bg-white hover:bg-[#F2F3F7] border font-semibold text-[#1D2023] flex items-center justify-between gap-2 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none ${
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

      {isOpen &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: 'fixed',
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              maxHeight: `${coords.maxHeight}px`,
              ...(coords.top !== undefined ? { top: `${coords.top}px` } : {}),
              ...(coords.bottom !== undefined ? { bottom: `${coords.bottom}px` } : {}),
            }}
            className="z-[300] overflow-y-auto bg-white rounded-2xl border border-[#EBECEF] shadow-xl p-1.5 space-y-0.5 font-mts-compact animate-in fade-in zoom-in-95 duration-150"
          >
            {options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value || '__empty__'}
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
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{opt.label}</div>
                    {opt.hint && (
                      <div className="text-[10px] text-[#626C77] font-medium truncate">
                        {opt.hint}
                      </div>
                    )}
                  </div>
                  {isSelected && <Check className="w-3.5 h-3.5 text-[#0077FF] shrink-0" />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
};

