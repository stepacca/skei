import { useEffect, useRef } from 'react';
import { animate, useMotionValue } from 'motion/react';

// Reference-counted viewport scroll lock so nested sheets never unlock early
// or lose the underlying window scroll offset on iOS / Android Safari & Chrome.
let activeScrollLocks = 0;
let lockedScrollY = 0;
let prevStyles: {
  htmlOverflow: string;
  htmlOverscroll: string;
  bodyOverflow: string;
  bodyOverscroll: string;
  bodyPosition: string;
  bodyTop: string;
  bodyLeft: string;
  bodyRight: string;
  bodyWidth: string;
  bodyPaddingRight: string;
} | null = null;

function acquireScrollLock() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (activeScrollLocks === 0) {
    const html = document.documentElement;
    const body = document.body;
    lockedScrollY = window.scrollY || window.pageYOffset || 0;
    const scrollbarGap = window.innerWidth - html.clientWidth;

    prevStyles = {
      htmlOverflow: html.style.overflow,
      htmlOverscroll: html.style.overscrollBehavior,
      bodyOverflow: body.style.overflow,
      bodyOverscroll: body.style.overscrollBehavior,
      bodyPosition: body.style.position,
      bodyTop: body.style.top,
      bodyLeft: body.style.left,
      bodyRight: body.style.right,
      bodyWidth: body.style.width,
      bodyPaddingRight: body.style.paddingRight,
    };

    html.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';
    body.style.position = 'fixed';
    body.style.top = `-${lockedScrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
    if (scrollbarGap > 0) {
      body.style.paddingRight = `${scrollbarGap}px`;
    }
  }
  activeScrollLocks += 1;
}

function releaseScrollLock() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  activeScrollLocks = Math.max(0, activeScrollLocks - 1);
  if (activeScrollLocks === 0 && prevStyles) {
    const html = document.documentElement;
    const body = document.body;
    const saved = prevStyles;
    const restoreY = lockedScrollY;
    prevStyles = null;

    html.style.overflow = saved.htmlOverflow;
    html.style.overscrollBehavior = saved.htmlOverscroll;
    body.style.overflow = saved.bodyOverflow;
    body.style.overscrollBehavior = saved.bodyOverscroll;
    body.style.position = saved.bodyPosition;
    body.style.top = saved.bodyTop;
    body.style.left = saved.bodyLeft;
    body.style.right = saved.bodyRight;
    body.style.width = saved.bodyWidth;
    body.style.paddingRight = saved.bodyPaddingRight;

    window.scrollTo({ top: restoreY, behavior: 'instant' as ScrollBehavior });
  }
}

export function useScrollLock(isLocked: boolean) {
  useEffect(() => {
    if (!isLocked) return;
    acquireScrollLock();
    return () => releaseScrollLock();
  }, [isLocked]);
}

function findVerticalScrollContainer(
  target: EventTarget | null,
  boundary: HTMLElement
): HTMLElement | null {
  let node = target instanceof HTMLElement ? target : null;
  while (node && node !== boundary) {
    const style = window.getComputedStyle(node);
    const overflowY = style.overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      node.scrollHeight > node.clientHeight + 1
    ) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

interface UseBottomSheetPullOptions {
  isOpen: boolean;
  isMobile: boolean;
  onClose: () => void;
  dismissOffset?: number;
  dismissVelocity?: number;
}

export function useBottomSheetPull({
  isOpen,
  isMobile,
  onClose,
  dismissOffset = 78,
  dismissVelocity = 360,
}: UseBottomSheetPullOptions) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const pullY = useMotionValue(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Reset pull offset whenever the sheet opens or switches breakpoint
  useEffect(() => {
    if (isOpen) {
      pullY.set(0);
    }
  }, [isOpen, isMobile, pullY]);

  useEffect(() => {
    if (!isOpen || !isMobile) return;
    const el = sheetRef.current;
    if (!el) return;

    type GestureMode = 'idle' | 'pending-handle' | 'pending-body' | 'pulling' | 'scrolling' | 'ignored';
    let mode: GestureMode = 'idle';
    let startX = 0;
    let startY = 0;
    let anchorY = 0;
    let lastY = 0;
    let lastTime = 0;
    let velocityY = 0;
    let scrollEl: HTMLElement | null = null;
    let dragLockAcquired = false;

    const resetGesture = () => {
      mode = 'idle';
      scrollEl = null;
      dragLockAcquired = false;
      velocityY = 0;
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        mode = 'ignored';
        return;
      }

      const targetEl = e.target instanceof HTMLElement ? e.target : null;
      if (targetEl?.closest('[data-no-sheet-drag="true"]')) {
        mode = 'ignored';
        return;
      }

      const touch = e.touches[0];
      startX = touch.clientX;
      startY = touch.clientY;
      anchorY = touch.clientY;
      lastY = touch.clientY;
      lastTime = performance.now();
      velocityY = 0;
      dragLockAcquired = false;

      const isHandle = Boolean(targetEl?.closest('[data-sheet-handle="true"]'));
      scrollEl = isHandle ? null : findVerticalScrollContainer(targetEl, el);
      mode = isHandle ? 'pending-handle' : 'pending-body';
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (mode === 'idle' || mode === 'ignored') return;
      if (e.touches.length !== 1) {
        mode = 'ignored';
        return;
      }

      const touch = e.touches[0];
      const now = performance.now();
      const dt = Math.max(1, now - lastTime);
      const instantVelocity = ((touch.clientY - lastY) / dt) * 1000;
      velocityY = velocityY * 0.45 + instantVelocity * 0.55;
      lastY = touch.clientY;
      lastTime = now;

      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;

      if (mode === 'pending-handle') {
        if (Math.abs(dy) < 5 && Math.abs(dx) < 5) return;
        if (Math.abs(dx) > Math.abs(dy) * 1.15) {
          mode = 'ignored';
          return;
        }
        if (dy > 0) {
          mode = 'pulling';
          anchorY = touch.clientY;
          dragLockAcquired = true;
        } else {
          mode = 'ignored';
          return;
        }
      } else if (mode === 'pending-body') {
        if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
        if (Math.abs(dx) > Math.abs(dy) * 1.1) {
          mode = 'ignored';
          return;
        }
        const currentScrollTop = scrollEl ? scrollEl.scrollTop : 0;
        if (dy > 0 && currentScrollTop <= 1) {
          mode = 'pulling';
          anchorY = touch.clientY;
          dragLockAcquired = true;
        } else {
          mode = 'scrolling';
          return;
        }
      } else if (mode === 'scrolling') {
        // If user scrolled back all the way up to top during one continuous swipe
        // and keeps pulling downward, transition smoothly into pull-to-dismiss.
        if (scrollEl && scrollEl.scrollTop <= 0 && touch.clientY > startY && instantVelocity > 0) {
          const prevPull = pullY.get();
          if (!dragLockAcquired) {
            anchorY = touch.clientY;
            dragLockAcquired = true;
            mode = 'pulling';
          } else if (prevPull >= 0) {
            mode = 'pulling';
          }
        } else {
          return;
        }
      }

      if (mode === 'pulling') {
        const delta = Math.max(0, touch.clientY - anchorY);
        if (delta > 0 || pullY.get() > 0) {
          if (e.cancelable) {
            e.preventDefault();
          }
          pullY.set(delta);
        }
      }
    };

    const handleTouchEndOrCancel = () => {
      if (mode === 'pulling') {
        const offset = pullY.get();
        const shouldDismiss =
          offset >= dismissOffset || (offset >= 22 && velocityY >= dismissVelocity);
        if (shouldDismiss) {
          onCloseRef.current();
        } else {
          animate(pullY, 0, { type: 'spring', stiffness: 460, damping: 34, mass: 0.85 });
        }
      } else if (pullY.get() !== 0) {
        animate(pullY, 0, { type: 'spring', stiffness: 460, damping: 34, mass: 0.85 });
      }
      resetGesture();
    };

    el.addEventListener('touchstart', handleTouchStart, { passive: true });
    el.addEventListener('touchmove', handleTouchMove, { passive: false });
    el.addEventListener('touchend', handleTouchEndOrCancel, { passive: true });
    el.addEventListener('touchcancel', handleTouchEndOrCancel, { passive: true });

    return () => {
      el.removeEventListener('touchstart', handleTouchStart);
      el.removeEventListener('touchmove', handleTouchMove);
      el.removeEventListener('touchend', handleTouchEndOrCancel);
      el.removeEventListener('touchcancel', handleTouchEndOrCancel);
    };
  }, [isOpen, isMobile, dismissOffset, dismissVelocity, pullY]);

  // Optional mouse drag support on the grab handle for desktop responsive testing
  const onHandlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (!isMobile || e.pointerType === 'touch' || e.button !== 0) return;
    const startY = e.clientY;
    let lastY = startY;
    let lastTime = performance.now();
    let velocityY = 0;

    const handleMove = (ev: PointerEvent) => {
      const now = performance.now();
      const dt = Math.max(1, now - lastTime);
      const instantVel = ((ev.clientY - lastY) / dt) * 1000;
      velocityY = velocityY * 0.45 + instantVel * 0.55;
      lastY = ev.clientY;
      lastTime = now;
      pullY.set(Math.max(0, ev.clientY - startY));
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      const offset = pullY.get();
      if (offset >= dismissOffset || (offset >= 22 && velocityY >= dismissVelocity)) {
        onCloseRef.current();
      } else {
        animate(pullY, 0, { type: 'spring', stiffness: 460, damping: 34, mass: 0.85 });
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  return {
    sheetRef,
    pullY,
    onHandlePointerDown,
  };
}
