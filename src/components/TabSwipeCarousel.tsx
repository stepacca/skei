import React, { createContext, useContext, useState, useEffect, useRef, useMemo } from 'react';

export type AppTab = 'log' | 'movements' | 'accounts' | 'stats';

interface TabCarouselStateValue {
  activeTab: AppTab;
  isCarouselSettled: boolean;
}

const TabCarouselStateContext = createContext<TabCarouselStateValue>({
  activeTab: 'movements',
  isCarouselSettled: true,
});

export function useTabCarouselState() {
  return useContext(TabCarouselStateContext);
}

interface TabSwipeCarouselProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  disabled?: boolean;
  onDragOffset?: (progressIndex: number | null) => void;
  children: {
    log: React.ReactNode;
    movements: React.ReactNode;
    accounts: React.ReactNode;
    stats: React.ReactNode;
  };
}

const TAB_ORDER: AppTab[] = ['log', 'movements', 'accounts', 'stats'];

export const TabSwipeCarousel: React.FC<TabSwipeCarouselProps> = ({
  activeTab,
  onTabChange,
  disabled = false,
  onDragOffset,
  children,
}) => {
  const currentIndex = useMemo(() => TAB_ORDER.indexOf(activeTab), [activeTab]);
  const [dragDeltaX, setDragDeltaX] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [animatingIndices, setAnimatingIndices] = useState<Set<number>>(() => new Set([currentIndex]));
  const [transitionStartIndex, setTransitionStartIndex] = useState<number | null>(null);
  const [isTransitionReady, setIsTransitionReady] = useState<boolean>(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const prevIndexRef = useRef<number>(currentIndex);

  // Track gestures for both touch and mouse
  const gestureState = useRef<{
    active: boolean;
    isMouse: boolean;
    startX: number;
    startY: number;
    startTime: number;
    isEdgeSwipe: boolean;
    edgeSide: 'left' | 'right' | null;
    directionLocked: boolean;
    isSwipingHorizontal: boolean;
  }>({
    active: false,
    isMouse: false,
    startX: 0,
    startY: 0,
    startTime: 0,
    isEdgeSwipe: false,
    edgeSide: null,
    directionLocked: false,
    isSwipingHorizontal: false,
  });

  // Expand active and previous/target tabs during transition; settle cleanly to transform:none when idle
  useEffect(() => {
    const prevIdx = prevIndexRef.current;
    if (prevIdx !== currentIndex) {
      setAnimatingIndices(new Set([prevIdx, currentIndex]));
      setTransitionStartIndex(prevIdx);
      setIsTransitionReady(false);
      prevIndexRef.current = currentIndex;

      let raf1 = 0;
      let raf2 = 0;
      raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setIsTransitionReady(true);
        });
      });

      const timer = setTimeout(() => {
        setAnimatingIndices(new Set([currentIndex]));
        setTransitionStartIndex(null);
        setIsTransitionReady(false);
      }, 350);

      return () => {
        window.cancelAnimationFrame(raf1);
        window.cancelAnimationFrame(raf2);
        clearTimeout(timer);
      };
    }
  }, [currentIndex]);

  const containerWidth = containerRef.current?.offsetWidth || (typeof window !== 'undefined' ? window.innerWidth : 400);

  useEffect(() => {
    if (isDragging && dragDeltaX !== 0) {
      const set = new Set<number>([currentIndex]);
      if (dragDeltaX < 0 && currentIndex < TAB_ORDER.length - 1) {
        set.add(currentIndex + 1);
      } else if (dragDeltaX > 0 && currentIndex > 0) {
        set.add(currentIndex - 1);
      }
      setAnimatingIndices(set);

      if (onDragOffset && containerWidth > 0) {
        const floatIdx = Math.max(0, Math.min(TAB_ORDER.length - 1, currentIndex - (dragDeltaX / containerWidth)));
        onDragOffset(floatIdx);
      }
    } else {
      onDragOffset?.(null);
    }
  }, [isDragging, dragDeltaX, currentIndex, containerWidth, onDragOffset]);

  // Calculate current translateX percentage when in 400%-wide track mode
  let dragPercent = 0;
  if (containerWidth > 0 && dragDeltaX !== 0) {
    dragPercent = (dragDeltaX / containerWidth) * 25;

    // Rubber-band resistance at boundaries
    if ((currentIndex === 0 && dragDeltaX > 0) || (currentIndex === TAB_ORDER.length - 1 && dragDeltaX < 0)) {
      dragPercent = (dragDeltaX / containerWidth) * 6;
    }
  }

  const pendingTransition = prevIndexRef.current !== currentIndex;

  const isSettled =
    !isDragging &&
    !pendingTransition &&
    transitionStartIndex === null &&
    animatingIndices.size === 1 &&
    animatingIndices.has(currentIndex);

  const displayIndex =
    pendingTransition
      ? prevIndexRef.current
      : transitionStartIndex !== null && !isTransitionReady
      ? transitionStartIndex
      : currentIndex;
  const baseTranslateX = -(displayIndex * 25);
  const currentTranslateX = baseTranslateX + dragPercent;

  // Helper to test if an element is an interactive element where dragging should not hijack clicks
  const isInteractiveTarget = (target: HTMLElement | null) => {
    if (!target) return false;
    const tag = target.tagName;
    if (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      target.isContentEditable ||
      target.closest('input, textarea, select, .gmp-map, button, a, summary, [role="button"], [data-interactive="true"], [data-no-swipe="true"], .cursor-pointer, .cursor-text')
    ) {
      return true;
    }
    return false;
  };

  // Start Gesture (Touch or Mouse)
  const startGesture = (clientX: number, clientY: number, target: HTMLElement | null, isMouse: boolean) => {
    if (disabled) return;
    if (isInteractiveTarget(target)) {
      gestureState.current.active = false;
      return;
    }

    const screenWidth = window.innerWidth;
    const isLeftEdge = clientX <= 75;
    const isRightEdge = clientX >= screenWidth - 75;
    const isEdgeSwipe = isLeftEdge || isRightEdge;

    const isInsideScrollableRail = !!target?.closest('.overflow-x-auto, [data-prevent-swipe="true"]');
    if (isInsideScrollableRail && !isEdgeSwipe) {
      gestureState.current.active = false;
      return;
    }

    gestureState.current = {
      active: true,
      isMouse,
      startX: clientX,
      startY: clientY,
      startTime: Date.now(),
      isEdgeSwipe,
      edgeSide: isLeftEdge ? 'left' : isRightEdge ? 'right' : null,
      directionLocked: false,
      isSwipingHorizontal: false,
    };
  };

  const moveGesture = (clientX: number, clientY: number, cancelable: boolean, preventDefault: () => void) => {
    if (!gestureState.current.active) return;
    const dx = clientX - gestureState.current.startX;
    const dy = clientY - gestureState.current.startY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    const threshold = gestureState.current.isMouse ? 12 : 8;
    if (!gestureState.current.directionLocked) {
      if (absX > threshold || absY > threshold) {
        gestureState.current.directionLocked = true;
        if (absX > absY * 1.15 || gestureState.current.isEdgeSwipe) {
          gestureState.current.isSwipingHorizontal = true;
          setIsDragging(true);
        } else {
          gestureState.current.active = false;
          return;
        }
      }
    }

    if (gestureState.current.isSwipingHorizontal) {
      if (cancelable) {
        preventDefault();
      }
      setDragDeltaX(dx);
    }
  };

  const endGesture = () => {
    if (!gestureState.current.active || !gestureState.current.isSwipingHorizontal) {
      gestureState.current.active = false;
      setIsDragging(false);
      setDragDeltaX(0);
      onDragOffset?.(null);
      return;
    }

    const dt = Date.now() - gestureState.current.startTime;
    const absDx = Math.abs(dragDeltaX);
    const velocity = absDx / (dt || 1);

    const isFlick = velocity > 0.32 && absDx > 25;
    const isPastThreshold = absDx > 55 || isFlick;

    if (isPastThreshold) {
      if (dragDeltaX < 0 && currentIndex < TAB_ORDER.length - 1) {
        onTabChange(TAB_ORDER[currentIndex + 1]);
      } else if (dragDeltaX > 0 && currentIndex > 0) {
        onTabChange(TAB_ORDER[currentIndex - 1]);
      }
    }

    gestureState.current.active = false;
    setIsDragging(false);
    setDragDeltaX(0);
    onDragOffset?.(null);
  };

  // Touch Handlers
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    startGesture(touch.clientX, touch.clientY, e.target as HTMLElement | null, false);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    moveGesture(touch.clientX, touch.clientY, e.cancelable, () => e.preventDefault());
  };

  const handleTouchEnd = () => endGesture();
  const handleTouchCancel = () => endGesture();

  // Mouse Handlers for Desktop Click-and-Drag
  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    startGesture(e.clientX, e.clientY, e.target as HTMLElement | null, true);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    moveGesture(e.clientX, e.clientY, true, () => e.preventDefault());
  };

  const handleMouseUp = () => endGesture();
  const handleMouseLeave = () => {
    if (gestureState.current.active && gestureState.current.isMouse) {
      endGesture();
    }
  };

  const enableSlideTransition =
    !isSettled &&
    !isDragging &&
    !pendingTransition &&
    (transitionStartIndex === null || isTransitionReady);

  const carouselStateValue = useMemo(
    () => ({ activeTab, isCarouselSettled: isSettled }),
    [activeTab, isSettled]
  );

  return (
    <TabCarouselStateContext.Provider value={carouselStateValue}>
      <div
        ref={containerRef}
        className={`tab-carousel-wrapper w-[calc(100%+1rem)] -mx-2 overflow-x-clip min-w-0 relative touch-pan-y ${
          isDragging ? 'cursor-grabbing' : ''
        }`}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
      >
        {/* When settled, render without transform/overflow so inner fixed/sticky headers bind cleanly to viewport */}
        <div
          className={`tab-carousel-track flex flex-row items-start min-w-0 ${
            isSettled ? 'w-full' : 'w-[400%]'
          } ${
            enableSlideTransition
              ? 'transition-transform duration-320 ease-[cubic-bezier(0.16,1,0.3,1)]'
              : ''
          }`}
          style={
            isSettled
              ? undefined
              : {
                  transform: `translate3d(${currentTranslateX}%, 0, 0)`,
                  willChange: 'transform',
                }
          }
        >
          {TAB_ORDER.map((tab, idx) => {
            const isActive = idx === currentIndex;
            const isExpanded = animatingIndices.has(idx) || isActive;

            return (
              <div
                key={tab}
                className={`tab-carousel-pane shrink-0 min-w-0 px-2 transition-opacity duration-200 ${
                  isSettled
                    ? isActive
                      ? 'w-full h-auto overflow-visible visible pointer-events-auto opacity-100'
                      : 'hidden'
                    : isExpanded
                    ? 'w-1/4 h-auto overflow-visible visible pointer-events-auto opacity-100'
                    : 'w-1/4 max-h-0 overflow-hidden invisible pointer-events-none opacity-0'
                }`}
                aria-hidden={!isActive}
              >
                {children[tab]}
              </div>
            );
          })}
        </div>

        {/* Subtle edge swipe indicators on mobile/desktop when dragging near screen sides */}
        {isDragging && dragDeltaX > 15 && currentIndex > 0 && (
          <div className="absolute left-0 top-0 bottom-0 w-3 bg-gradient-to-r from-sky-500/20 to-transparent pointer-events-none" />
        )}
        {isDragging && dragDeltaX < -15 && currentIndex < TAB_ORDER.length - 1 && (
          <div className="absolute right-0 top-0 bottom-0 w-3 bg-gradient-to-l from-sky-500/20 to-transparent pointer-events-none" />
        )}
      </div>
    </TabCarouselStateContext.Provider>
  );
};
