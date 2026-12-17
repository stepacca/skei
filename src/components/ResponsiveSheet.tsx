import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { BACKDROP_TRANSITION, SPRING_MODAL } from '../utils/motion';
import { useScrollLock, useBottomSheetPull } from '../hooks/useBottomSheet';

interface ResponsiveSheetProps {
  isOpen: boolean;
  onClose: () => void;
  zIndexClass?: string;
  maxWidthClass?: string;
  backdropClassName?: string;
  cardClassName?: string;
  disableBackdropDismiss?: boolean;
  showGrabHandle?: boolean;
  children: React.ReactNode;
}

export const useIsMobileViewport = (breakpoint = 640) => {
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < breakpoint
  );

  useEffect(() => {
    const update = () => setIsMobile(window.innerWidth < breakpoint);
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [breakpoint]);

  return isMobile;
};

export const ResponsiveSheet: React.FC<ResponsiveSheetProps> = ({
  isOpen,
  onClose,
  zIndexClass = 'z-50',
  maxWidthClass = 'sm:max-w-md',
  backdropClassName = 'bg-zinc-950/60',
  cardClassName = '',
  disableBackdropDismiss = false,
  showGrabHandle = true,
  children,
}) => {
  const isMobile = useIsMobileViewport(640);

  useScrollLock(isOpen);

  const { sheetRef, pullY, onHandlePointerDown } = useBottomSheetPull({
    isOpen,
    isMobile,
    onClose,
  });

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="responsive-sheet-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={BACKDROP_TRANSITION}
          onClick={e => {
            if (!disableBackdropDismiss && e.target === e.currentTarget) {
              onClose();
            }
          }}
          className={`fixed inset-0 ${zIndexClass} ${backdropClassName} backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 md:p-6 cursor-pointer touch-none overscroll-none`}
        >
          <motion.div
            key="responsive-sheet-card-frame"
            initial={{
              opacity: isMobile ? 1 : 0,
              y: isMobile ? '100%' : 12,
              scale: isMobile ? 1 : 0.96,
            }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{
              opacity: isMobile ? 1 : 0,
              y: isMobile ? '100%' : 10,
              scale: isMobile ? 1 : 0.96,
            }}
            transition={
              isMobile
                ? { type: 'spring', stiffness: 420, damping: 34, mass: 0.85 }
                : SPRING_MODAL
            }
            onClick={e => e.stopPropagation()}
            className={`w-full ${maxWidthClass} flex justify-center`}
          >
            <motion.div
              ref={sheetRef}
              style={isMobile ? { y: pullY } : undefined}
              className={`bg-white dark:bg-zinc-900 rounded-t-[28px] sm:rounded-3xl border-t sm:border border-zinc-200/90 dark:border-zinc-800 shadow-2xl w-full max-h-[92dvh] sm:max-h-[90vh] flex flex-col relative text-zinc-900 dark:text-zinc-100 transition-colors cursor-default overflow-hidden touch-pan-y overscroll-contain ${cardClassName}`}
            >
              {isMobile && showGrabHandle && (
                <div
                  data-sheet-handle="true"
                  onPointerDown={onHandlePointerDown}
                  className="pt-2.5 pb-1.5 flex justify-center shrink-0 touch-none select-none cursor-grab active:cursor-grabbing"
                >
                  <div className="w-10 h-1.5 rounded-full bg-zinc-300 dark:bg-zinc-700" />
                </div>
              )}
              {children}
            </motion.div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
