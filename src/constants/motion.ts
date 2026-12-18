import { Easing } from 'react-native-reanimated';

/**
 * Centralized motion timing, easing, spring, and scale tokens for GRN Construction.
 *
 * Guidelines:
 * - Button feedback: 80–120 ms
 * - Tooltip: 120–180 ms
 * - Tab indicator: 150–220 ms
 * - Screen transitions: 200–300 ms
 * - Bottom sheets: 220–300 ms
 * - Content fade: 150–200 ms
 *
 * Prefer transform and opacity animations on the UI thread, and always respect
 * system reduced-motion accessibility preferences.
 */
export const MotionDurations = {
  buttonPress: 100,
  tooltip: 150,
  tabIndicator: 180,
  screenTransition: 240,
  bottomSheet: 240,
  contentFade: 170,
  dialogEnter: 180,
  dialogFade: 160,
  bannerEnter: 200,
  bannerExit: 160,
  reducedMotion: 80,
} as const;

export const MotionScales = {
  buttonPressed: 0.98,
  dialogInitial: 0.96,
  tooltipInitial: 0.96,
  tabPillInactive: 0.92,
} as const;

export const MotionEasings = {
  standard: Easing.out(Easing.cubic),
  decelerate: Easing.out(Easing.quad),
  accelerate: Easing.in(Easing.quad),
  easeInOut: Easing.inOut(Easing.ease),
} as const;

export const MotionSprings = {
  sheetEnter: {
    damping: 26,
    stiffness: 280,
    mass: 0.9,
  },
  sheetSnapBack: {
    damping: 24,
    stiffness: 280,
    mass: 0.9,
  },
  bannerEnter: {
    tension: 80,
    friction: 11,
  },
} as const;

export function resolveMotionDuration(
  durationMs: number,
  reducedMotion: boolean | null | undefined,
): number {
  return reducedMotion ? MotionDurations.reducedMotion : durationMs;
}
