export const EASE_SETTLE = [0.16, 1, 0.3, 1] as const;

export const SPRING_PILL = {
  type: 'spring' as const,
  stiffness: 440,
  damping: 30,
  mass: 0.8,
};

export const SPRING_SNAPPY = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 32,
  mass: 0.85,
};

export const SPRING_MODAL = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 30,
  mass: 0.82,
};

export const SPRING_LIST = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 32,
  mass: 0.85,
};

export const SPRING_TAP = {
  type: 'spring' as const,
  stiffness: 520,
  damping: 24,
};

export const BACKDROP_TRANSITION = {
  duration: 0.16,
  ease: EASE_SETTLE,
};

export const ACCORDION_TRANSITION = {
  duration: 0.18,
  ease: EASE_SETTLE,
};
