import React, { useState, useRef, useEffect, useMemo, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { ChevronDown, Check } from 'lucide-react';
import { EmojiGlyph } from './EmojiGlyph';

export interface CustomSelectOption {
  value: string;
  label: string;
  subtitle?: string;
  emoji?: string;
  colorDot?: string;
  icon?: React.ReactNode;
  trailing?: React.ReactNode;
  disabled?: boolean;
}

export interface CustomSelectGroup {
  label: string;
  options: CustomSelectOption[];
}

interface CustomSelectProps {
  value: string;
  onChange: (value: string) => void;
  options?: CustomSelectOption[];
  groups?: CustomSelectGroup[];
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  triggerClassName?: string;
  size?: 'compact' | 'xs' | 'sm';
  surface?: 'default' | 'card';
  align?: 'left' | 'right';
}

export const CustomSelect: React.FC<CustomSelectProps> = ({
  value,
  onChange,
  options,
  groups,
  placeholder = 'Select an option',
  ariaLabel,
  disabled = false,
  triggerClassName = '',
  size = 'xs',
  surface = 'default',
  align = 'left',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const [menuPosition, setMenuPosition] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
    openUpward: boolean;
  }>({
    top: 0,
    left: 0,
    width: 220,
    maxHeight: 260,
    openUpward: false,
  });

  const flatOptions = useMemo(() => {
    if (groups && groups.length > 0) {
      return groups.flatMap(g => g.options);
    }
    return options || [];
  }, [options, groups]);

  const selectedOption = useMemo(
    () => flatOptions.find(opt => opt.value === value) || null,
    [flatOptions, value]
  );

  const updatePosition = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const viewportH = window.innerHeight;
    const viewportW = window.innerWidth;

    const spaceBelow = viewportH - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const preferredMaxH = 260;
    const openUpward = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(preferredMaxH, openUpward ? spaceAbove : spaceBelow));

    const minMenuW = Math.max(rect.width, 180);
    const maxAllowedLeft = Math.max(8, viewportW - minMenuW - 8);
    const desiredLeft =
      align === 'right' ? rect.right - minMenuW : rect.left;
    const left = Math.min(Math.max(8, desiredLeft), maxAllowedLeft);

    const top = openUpward ? rect.top - 6 : rect.bottom + 6;

    setMenuPosition({
      top,
      left,
      width: Math.min(Math.max(rect.width, minMenuW), viewportW - 16),
      maxHeight,
      openUpward,
    });
  };

  useLayoutEffect(() => {
    if (!isOpen) return;
    updatePosition();
    const idx = flatOptions.findIndex(o => o.value === value && !o.disabled);
    setHighlightedIndex(idx >= 0 ? idx : flatOptions.findIndex(o => !o.disabled));
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setIsOpen(false);
        triggerRef.current?.focus();
        return;
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setHighlightedIndex(prev => {
          for (let offset = 1; offset <= flatOptions.length; offset++) {
            const candidate = (Math.max(-1, prev) + offset) % flatOptions.length;
            if (!flatOptions[candidate]?.disabled) return candidate;
          }
          return prev;
        });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setHighlightedIndex(prev => {
          for (let offset = 1; offset <= flatOptions.length; offset++) {
            const candidate =
              (Math.max(0, prev) - offset + flatOptions.length) % flatOptions.length;
            if (!flatOptions[candidate]?.disabled) return candidate;
          }
          return prev;
        });
      } else if (e.key === 'Enter') {
        if (highlightedIndex >= 0 && flatOptions[highlightedIndex] && !flatOptions[highlightedIndex].disabled) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          onChange(flatOptions[highlightedIndex].value);
          setIsOpen(false);
          triggerRef.current?.focus();
        }
      }
    };

    const handleScrollOrResize = (e: Event) => {
      if (e.type === 'scroll' && menuRef.current && menuRef.current.contains(e.target as Node)) {
        return;
      }
      updatePosition();
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [isOpen, flatOptions, highlightedIndex, onChange]);

  const handleSelectOption = (opt: CustomSelectOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  const renderOptionLeading = (opt: CustomSelectOption) => {
    if (opt.icon) {
      return <span className="shrink-0 flex items-center justify-center">{opt.icon}</span>;
    }
    if (opt.emoji) {
      return (
        <span className="shrink-0 text-sm leading-none flex items-center justify-center">
          <EmojiGlyph emoji={opt.emoji} />
        </span>
      );
    }
    if (opt.colorDot) {
      return (
        <span
          className="w-2.5 h-2.5 rounded-full shrink-0"
          style={{ backgroundColor: opt.colorDot }}
        />
      );
    }
    return null;
  };

  const renderOptionRow = (opt: CustomSelectOption, index: number) => {
    const isSelected = opt.value === value;
    const isHighlighted = index === highlightedIndex;

    return (
      <button
        key={`${opt.value}-${index}`}
        type="button"
        disabled={opt.disabled}
        onMouseEnter={() => setHighlightedIndex(index)}
        onClick={e => {
          e.stopPropagation();
          handleSelectOption(opt);
        }}
        className={`w-full px-2.5 py-2 rounded-xl text-left flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
          size === 'sm' ? 'text-xs sm:text-sm' : size === 'compact' ? 'text-[11.5px]' : 'text-xs'
        } ${
          isSelected
            ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 font-semibold'
            : isHighlighted
            ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-950 dark:text-white font-medium'
            : 'text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 font-medium'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {renderOptionLeading(opt)}
          <span className="truncate">{opt.label}</span>
          {opt.trailing && <span className="shrink-0 flex items-center">{opt.trailing}</span>}
          {opt.subtitle && (
            <span
              className={`text-[11px] font-mono shrink-0 truncate ${
                isSelected
                  ? 'text-zinc-300 dark:text-zinc-600'
                  : 'text-zinc-400 dark:text-zinc-500'
              }`}
            >
              {opt.subtitle}
            </span>
          )}
        </div>
        {isSelected && <Check className="w-3.5 h-3.5 shrink-0 stroke-[2.5]" />}
      </button>
    );
  };

  let runningIndex = 0;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={ariaLabel}
        onClick={() => {
          if (!disabled) setIsOpen(prev => !prev);
        }}
        className={`w-full ${
          size === 'compact'
            ? 'h-8 px-2.5 rounded-lg gap-1.5 text-[11px]'
            : size === 'sm'
            ? 'px-3 py-2 rounded-xl gap-2 text-xs sm:text-sm'
            : 'px-3 py-2 rounded-xl gap-2 text-xs'
        } ${
          surface === 'card'
            ? 'bg-white dark:bg-zinc-900'
            : 'bg-zinc-50 dark:bg-zinc-800/90'
        } border border-zinc-200 dark:border-zinc-700 hover:border-zinc-300 dark:hover:border-zinc-600 flex items-center justify-between text-left transition-colors focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
          isOpen
            ? 'border-zinc-950 dark:border-zinc-300 ring-2 ring-zinc-950/10 dark:ring-white/10'
            : ''
        } ${triggerClassName}`}
      >
        <span className={`flex items-center ${size === 'compact' ? 'gap-1.5' : 'gap-2'} min-w-0 flex-1`}>
          {selectedOption ? (
            <>
              {renderOptionLeading(selectedOption)}
              <span className="truncate font-semibold text-zinc-950 dark:text-zinc-100">
                {selectedOption.label}
              </span>
              {selectedOption.trailing && (
                <span className="shrink-0 flex items-center">{selectedOption.trailing}</span>
              )}
              {selectedOption.subtitle && (
                <span className="text-[11px] font-mono text-zinc-400 dark:text-zinc-500 shrink-0 truncate">
                  {selectedOption.subtitle}
                </span>
              )}
            </>
          ) : (
            <span className="truncate text-zinc-400 dark:text-zinc-500">
              {placeholder}
            </span>
          )}
        </span>
        <ChevronDown
          className={`${
            size === 'compact' ? 'w-3 h-3' : 'w-3.5 h-3.5'
          } text-zinc-400 dark:text-zinc-500 shrink-0 transition-transform duration-150 ${
            isOpen ? 'rotate-180 text-zinc-700 dark:text-zinc-300' : ''
          }`}
        />
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {isOpen && (
              <div
                className="fixed inset-0 z-[140] pointer-events-none"
                aria-hidden={!isOpen}
              >
                <motion.div
                  ref={menuRef}
                  role="listbox"
                  initial={{
                    opacity: 0,
                    scale: 0.97,
                    y: menuPosition.openUpward ? 6 : -6,
                  }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{
                    opacity: 0,
                    scale: 0.97,
                    y: menuPosition.openUpward ? 6 : -6,
                  }}
                  transition={{ type: 'spring', stiffness: 520, damping: 34 }}
                  style={{
                    position: 'fixed',
                    left: menuPosition.left,
                    width: menuPosition.width,
                    maxHeight: menuPosition.maxHeight,
                    ...(menuPosition.openUpward
                      ? { bottom: window.innerHeight - menuPosition.top }
                      : { top: menuPosition.top }),
                  }}
                  onClick={e => e.stopPropagation()}
                  className="pointer-events-auto overflow-y-auto p-1.5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-700/90 shadow-xl ring-1 ring-black/5 dark:ring-white/10 space-y-0.5"
                >
                  {groups && groups.length > 0
                    ? groups.map(grp => (
                        <div key={grp.label} className="space-y-0.5 pt-1 first:pt-0">
                          <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400 dark:text-zinc-500 select-none">
                            {grp.label}
                          </div>
                          {grp.options.map(opt => {
                            const idx = runningIndex++;
                            return renderOptionRow(opt, idx);
                          })}
                        </div>
                      ))
                    : flatOptions.map((opt, idx) => renderOptionRow(opt, idx))}
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
};
