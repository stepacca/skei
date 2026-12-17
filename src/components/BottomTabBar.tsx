import React, { useRef } from 'react';
import { motion } from 'motion/react';
import { Calculator, Receipt, Wallet, BarChart3 } from 'lucide-react';
import { useDeviceInput } from '../hooks/useDeviceInput';
import { useLedger } from '../context/LedgerContext';

interface BottomTabBarProps {
  activeTab: 'log' | 'movements' | 'accounts' | 'stats';
  setActiveTab: (tab: 'log' | 'movements' | 'accounts' | 'stats') => void;
  dragProgressIndex?: number | null;
}

const TABS: {
  id: 'log' | 'movements' | 'accounts' | 'stats';
  icon: React.ElementType;
}[] = [
  { id: 'log', icon: Calculator },
  { id: 'movements', icon: Receipt },
  { id: 'accounts', icon: Wallet },
  { id: 'stats', icon: BarChart3 },
];

const TAB_LABELS: Record<'en' | 'it', Record<'log' | 'movements' | 'accounts' | 'stats', string>> = {
  en: { log: 'Log', movements: 'Movements', accounts: 'Accounts', stats: 'Stats' },
  it: { log: 'Registra', movements: 'Movimenti', accounts: 'Conti', stats: 'Statistiche' },
};

/**
 * Synchronous haptic feedback helper for tab changes.
 * - Primary (Android & Vibration API): navigator.vibrate(6)
 * - Fallback (iOS Safari / iOS PWAs 17.4+): Dynamically creates and clicks an
 *   <input type="checkbox" switch> element inside a <label> to trigger WebKit's
 *   native Taptic Engine switch tick.
 */
export function triggerTabHaptic() {
  // 1. Android & devices with navigator.vibrate support
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator && typeof navigator.vibrate === 'function') {
      const vibrated = navigator.vibrate(6);
      if (vibrated) return;
    }
  } catch {
    // Vibration API failed or threw permission error; proceed to iOS fallback
  }

  // 2. iOS 17.4+ Safari & PWA haptic fallback
  try {
    if (typeof document !== 'undefined') {
      const label = document.createElement('label');
      label.setAttribute('aria-hidden', 'true');
      label.style.position = 'fixed';
      label.style.left = '-9999px';
      label.style.top = '-9999px';
      label.style.opacity = '0';
      label.style.pointerEvents = 'none';

      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      label.appendChild(input);

      document.body.appendChild(label);
      label.click();
      document.body.removeChild(label);
    }
  } catch {
    // Fail silently on browsers without switch support
  }
}

export const BottomTabBar: React.FC<BottomTabBarProps> = ({
  activeTab,
  setActiveTab,
}) => {
  const { isTouchDevice } = useDeviceInput();
  const { language } = useLedger();
  const barRef = useRef<HTMLDivElement>(null);

  const activeIndex = TABS.findIndex(t => t.id === activeTab);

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

  // Desktop / Mouse & Trackpad (pointer: fine / hover: hover): Hide the Bottom Tab Bar completely.
  if (!isTouchDevice) {
    return null;
  }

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

    if (dragPointerState.current.hasMoved && barRef.current) {
      const rect = barRef.current.getBoundingClientRect();
      const relativeX = e.clientX - rect.left;
      const slotWidth = rect.width / TABS.length;
      const targetIdx = Math.max(0, Math.min(TABS.length - 1, Math.floor(relativeX / slotWidth)));

      if (targetIdx !== activeIndex) {
        triggerTabHaptic();
        setActiveTab(TABS[targetIdx].id);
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
      ref={barRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      className="nav-bottom-bar fixed bottom-4 sm:bottom-5 inset-x-0 mx-auto w-[94%] max-w-md sm:max-w-lg md:max-w-xl z-50 rounded-full select-none pointer-events-auto bg-white/15 dark:bg-neutral-900/25 backdrop-blur-2xl backdrop-saturate-[180%] border border-white/35 dark:border-white/15 shadow-[inset_0_1px_1px_rgba(255,255,255,0.65),inset_0_-1px_2px_rgba(0,0,0,0.15),0_12px_32px_rgba(0,0,0,0.12)] p-2 sm:p-2.5 flex items-center justify-between gap-1 sm:gap-2 touch-none"
    >
      {TABS.map(tab => {
        const isActive = activeTab === tab.id;
        const Icon = tab.icon;
        const label = TAB_LABELS[language][tab.id];

        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              if (!dragPointerState.current.hasMoved) {
                if (activeTab !== tab.id) {
                  triggerTabHaptic();
                  setActiveTab(tab.id);
                }
              }
            }}
            className={`relative flex-1 py-2 sm:py-2.5 px-2 rounded-full flex flex-col items-center justify-center min-h-[52px] sm:min-h-[56px] active:scale-95 transition-transform duration-150 cursor-pointer select-none ${
              isActive
                ? 'text-zinc-950 dark:text-white font-bold'
                : 'text-zinc-600/90 dark:text-zinc-400/90 hover:text-zinc-950 dark:hover:text-white font-medium'
            }`}
            aria-label={label}
          >
            {/* Fluid Morphing Active Tab Pill (iOS 26 Liquid Glass) */}
            {isActive && (
              <motion.div
                layoutId="bottom-glass-pill"
                transition={{
                  type: 'spring',
                  stiffness: 420,
                  damping: 28,
                  mass: 0.8,
                }}
                className="absolute inset-0 rounded-full bg-white/35 dark:bg-white/15 shadow-[inset_0_1px_1.5px_rgba(255,255,255,0.85),0_2px_8px_rgba(0,0,0,0.08)] pointer-events-none"
              />
            )}

            <Icon
              className={`relative z-10 w-5 h-5 sm:w-5.5 sm:h-5.5 drop-shadow-sm transition-transform duration-150 ${
                isActive ? 'scale-110 stroke-[2.4]' : 'scale-100 stroke-[1.8]'
              }`}
            />
            <span className="relative z-10 text-xs sm:text-[13px] tracking-tight mt-0.5 sm:mt-1 drop-shadow-sm">
              {label}
            </span>
          </button>
        );
      })}
    </nav>
  );
};
