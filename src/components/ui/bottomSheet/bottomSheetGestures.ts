import { SheetMotionTokens } from '@/constants/theme';

export function computeSheetDismissThreshold(sheetHeight: number): number {
  if (!Number.isFinite(sheetHeight) || sheetHeight <= 0) {
    return SheetMotionTokens.dismissDistancePx;
  }
  const scaled = Math.round(sheetHeight * SheetMotionTokens.dismissDistanceRatio);
  return Math.min(
    SheetMotionTokens.maxDismissDistancePx,
    Math.max(SheetMotionTokens.minDismissDistancePx, scaled),
  );
}

export function shouldDismissSheet(dy: number, vy: number, sheetHeight: number): boolean {
  const threshold = computeSheetDismissThreshold(sheetHeight);
  return (
    dy > threshold ||
    (vy > SheetMotionTokens.dismissVelocity && dy > SheetMotionTokens.minVelocityDragPx)
  );
}

export function computeBackdropProgressFromDrag(translateY: number, sheetHeight: number): number {
  const effectiveHeight = Math.max(Number.isFinite(sheetHeight) ? sheetHeight : 0, 240);
  const clampedY = Math.max(0, translateY);
  return Math.max(0, Math.min(1, 1 - clampedY / effectiveHeight));
}

export function shouldCaptureHeaderDrag(
  dx: number,
  dy: number,
  activeTouches: number,
  dismissible: boolean,
  isClosing: boolean,
): boolean {
  if (!dismissible || isClosing || activeTouches > 1) return false;
  return (
    dy > SheetMotionTokens.headerDragThresholdPx &&
    Math.abs(dy) > Math.abs(dx) * SheetMotionTokens.headerDirectionalRatio
  );
}

export function shouldCaptureBodyDrag(params: {
  dx: number;
  dy: number;
  activeTouches: number;
  dismissible: boolean;
  isClosing: boolean;
  scrollOffsetY: number;
  isInputFocused: boolean;
}): boolean {
  const { dx, dy, activeTouches, dismissible, isClosing, scrollOffsetY, isInputFocused } = params;
  if (!dismissible || isClosing || activeTouches > 1 || isInputFocused) return false;
  if (scrollOffsetY > SheetMotionTokens.topScrollTolerancePx) return false;
  return (
    dy > SheetMotionTokens.bodyDragThresholdPx &&
    Math.abs(dy) > Math.abs(dx) * SheetMotionTokens.bodyDirectionalRatio
  );
}
