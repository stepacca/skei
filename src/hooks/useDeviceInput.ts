import { useState, useEffect } from 'react';

/**
 * Hook to detect the primary user input mechanism:
 * - Desktop / Mouse & Trackpad: pointer: fine AND hover: hover (isTouchDevice: false, isFinePointer: true)
 * - Touchscreen / Mobile: pointer: coarse OR hover: none (isTouchDevice: true, isFinePointer: false)
 */
export function useDeviceInput() {
  const [isTouchDevice, setIsTouchDevice] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const isFine = window.matchMedia('(pointer: fine) and (hover: hover)').matches;
    const isCoarse = window.matchMedia('(pointer: coarse), (hover: none)').matches;
    return !isFine || isCoarse;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const fineQuery = window.matchMedia('(pointer: fine) and (hover: hover)');
    const coarseQuery = window.matchMedia('(pointer: coarse), (hover: none)');

    const updateInputMethod = () => {
      const isFine = fineQuery.matches;
      const isCoarse = coarseQuery.matches;
      setIsTouchDevice(!isFine || isCoarse);
    };

    updateInputMethod();

    if (fineQuery.addEventListener) {
      fineQuery.addEventListener('change', updateInputMethod);
      coarseQuery.addEventListener('change', updateInputMethod);
      return () => {
        fineQuery.removeEventListener('change', updateInputMethod);
        coarseQuery.removeEventListener('change', updateInputMethod);
      };
    } else {
      fineQuery.addListener(updateInputMethod);
      coarseQuery.addListener(updateInputMethod);
      return () => {
        fineQuery.removeListener(updateInputMethod);
        coarseQuery.removeListener(updateInputMethod);
      };
    }
  }, []);

  return { isTouchDevice, isFinePointer: !isTouchDevice };
}

