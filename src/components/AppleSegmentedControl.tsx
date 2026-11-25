import React, { useRef } from 'react';
import { motion } from 'motion/react';

export interface TabItem {
  id: 'log' | 'movements' | 'accounts' | 'stats';
  fullLabel: string;
  shortLabel: string;
  icon: React.ElementType;
}

interface AppleSegmentedControlProps {
  tabs: TabItem[];
  activeTab: 'log' | 'movements' | 'accounts' | 'stats';
  onTabChange: (tab: 'log' | 'movements' | 'accounts' | 'stats') => void;
  dragProgressIndex?: number | null;
}

export const AppleSegmentedControl: React.FC<AppleSegmentedControlProps> = ({
  tabs,
  activeTab,
  onTabChange,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const dragPointerState = useRef<{
    isDown: boolean;
    startX: number;
    hasMoved: boolean;
    pointerId: number | null;
  }>({
    isDown: false,
    startX: 0,
    hasMoved: false,
    pointerId: null,
  });

  const activeIndex = tabs.findIndex(t => t.id === activeTab);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    dragPointerState.current = {
      isDown: true,
      startX: e.clientX,
      hasMoved: false,
      pointerId: e.pointerId,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragPointerState.current.isDown) return;
    const deltaX = e.clientX - dragPointerState.current.startX;

    if (!dragPointerState.current.hasMoved && Math.abs(deltaX) > 8) {
      dragPointerState.current.hasMoved = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }

    if (dragPointerState.current.hasMoved && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const relativeX = e.clientX - rect.left;
      const slotWidth = rect.width / tabs.length;
      const targetIdx = Math.max(0, Math.min(tabs.length - 1, Math.floor(relativeX / slotWidth)));

      if (targetIdx !== activeIndex) {
        onTabChange(tabs[targetIdx].id);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragPointerState.current.isDown) return;

    try {
      if (dragPointerState.current.pointerId !== null) {
        e.currentTarget.releasePointerCapture(dragPointerState.current.pointerId);
      }
    } catch {
      // Ignore
    }

    dragPointerState.current.isDown = false;
    dragPointerState.current.hasMoved = false;
  };

  const handlePointerCancel = () => {
    dragPointerState.current.isDown = false;
    dragPointerState.current.hasMoved = false;
  };

  return (
    <nav
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      className="nav-top-switcher relative flex items-center gap-0.5 sm:gap-1 p-1 rounded-full bg-white/20 dark:bg-black/30 border border-white/30 dark:border-white/10 shadow-[inset_0_1px_2px_rgba(0,0,0,0.06)] shrink-0 select-none touch-none"
    >
      {tabs.map(link => {
        const isActive = activeTab === link.id;
        const Icon = link.icon;

        return (
          <button
            key={link.id}
            type="button"
            onClick={() => {
              if (!dragPointerState.current.hasMoved) {
                onTabChange(link.id);
              }
            }}
            title={link.fullLabel}
            aria-label={link.fullLabel}
            className={`nav-tab-btn relative px-3 py-1.5 rounded-full flex items-center justify-center gap-1.5 active:scale-95 transition-transform duration-150 cursor-pointer select-none ${
              isActive
                ? 'text-zinc-950 dark:text-white font-bold'
                : 'text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white font-medium'
            }`}
          >
            {/* Fluid Morphing Active Tab Pill (iOS 26 Liquid Glass) */}
            {isActive && (
              <motion.div
                layoutId="top-glass-pill"
                transition={{
                  type: 'spring',
                  stiffness: 420,
                  damping: 28,
                  mass: 0.8,
                }}
                className="absolute inset-0 rounded-full bg-white/50 dark:bg-white/20 shadow-[inset_0_1px_1.5px_rgba(255,255,255,0.85),0_2px_8px_rgba(0,0,0,0.12)] border border-white/25 pointer-events-none"
              />
            )}

            <Icon className="relative z-10 w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 drop-shadow-sm" />

            {/* Label Fallback Strategy: Option A (Vertical on 680-920px), Option B (Hidden on <680px), Full on >920px */}
            <span className="relative z-10 nav-tab-label drop-shadow-sm">
              <span className="nav-tab-short">{link.shortLabel}</span>
              <span className="nav-tab-full">{link.fullLabel}</span>
            </span>
          </button>
        );
      })}
    </nav>
  );
};
