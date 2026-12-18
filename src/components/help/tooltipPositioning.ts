import { Radius } from '@/constants/theme';

export interface AnchorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type TooltipPlacement = 'top' | 'bottom' | 'left' | 'right';

export interface ComputedTooltipLayout {
  placement: TooltipPlacement;
  left: number;
  top: number;
  width: number;
  arrowLeft: number;
  arrowTop: number;
  showArrow: boolean;
}

export const TOOLTIP_MAX_WIDTH = 300;
export const TOOLTIP_EDGE_MARGIN = 12;
export const TOOLTIP_TRIGGER_GAP = 8;
export const TOOLTIP_ARROW_WIDTH = 16;
export const TOOLTIP_ARROW_HEIGHT = 8;
export const TOOLTIP_CORNER_CLEARANCE = Radius.lg;

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Computes anchored floating tooltip coordinates and pointer arrow alignment
 * while respecting safe areas, keyboard height, rounded corners, and screen boundaries.
 */
export function computeTooltipPosition(params: {
  anchor: AnchorRect;
  tooltipWidth: number;
  tooltipHeight: number;
  windowWidth: number;
  windowHeight: number;
  safeTop: number;
  safeBottom: number;
  safeLeft: number;
  safeRight: number;
  keyboardHeight: number;
}): ComputedTooltipLayout {
  const {
    anchor,
    tooltipWidth,
    tooltipHeight,
    windowWidth,
    windowHeight,
    safeTop,
    safeBottom,
    safeLeft,
    safeRight,
    keyboardHeight,
  } = params;

  const minX = safeLeft + TOOLTIP_EDGE_MARGIN;
  const maxX = Math.max(minX, windowWidth - safeRight - TOOLTIP_EDGE_MARGIN - tooltipWidth);
  const minY = safeTop + TOOLTIP_EDGE_MARGIN;
  const effectiveBottom = windowHeight - Math.max(safeBottom, keyboardHeight) - TOOLTIP_EDGE_MARGIN;
  const maxY = Math.max(minY, effectiveBottom - tooltipHeight);

  const anchorCenterX = anchor.x + anchor.width / 2;
  const anchorCenterY = anchor.y + anchor.height / 2;

  const spaceAbove = anchor.y - minY - TOOLTIP_TRIGGER_GAP - TOOLTIP_ARROW_HEIGHT;
  const spaceBelow = effectiveBottom - (anchor.y + anchor.height) - TOOLTIP_TRIGGER_GAP - TOOLTIP_ARROW_HEIGHT;

  let placement: TooltipPlacement = 'top';
  if (spaceAbove >= tooltipHeight) {
    placement = 'top';
  } else if (spaceBelow >= tooltipHeight) {
    placement = 'bottom';
  } else if (anchor.x - minX - TOOLTIP_TRIGGER_GAP - TOOLTIP_ARROW_HEIGHT >= tooltipWidth) {
    placement = 'left';
  } else if (
    windowWidth - safeRight - TOOLTIP_EDGE_MARGIN - (anchor.x + anchor.width) - TOOLTIP_TRIGGER_GAP - TOOLTIP_ARROW_HEIGHT >=
    tooltipWidth
  ) {
    placement = 'right';
  } else {
    placement = spaceBelow >= spaceAbove ? 'bottom' : 'top';
  }

  let left = clamp(anchorCenterX - tooltipWidth / 2, minX, maxX);
  let top = minY;
  let arrowLeft = clamp(
    anchorCenterX - left - TOOLTIP_ARROW_WIDTH / 2,
    TOOLTIP_CORNER_CLEARANCE,
    tooltipWidth - TOOLTIP_CORNER_CLEARANCE - TOOLTIP_ARROW_WIDTH,
  );
  let arrowTop = 0;

  if (placement === 'top') {
    top = clamp(anchor.y - tooltipHeight - TOOLTIP_TRIGGER_GAP - TOOLTIP_ARROW_HEIGHT, minY, maxY);
    arrowTop = tooltipHeight - 1;
  } else if (placement === 'bottom') {
    top = clamp(anchor.y + anchor.height + TOOLTIP_TRIGGER_GAP + TOOLTIP_ARROW_HEIGHT, minY, maxY);
    arrowTop = -(TOOLTIP_ARROW_HEIGHT - 1);
  } else if (placement === 'left') {
    left = clamp(anchor.x - tooltipWidth - TOOLTIP_TRIGGER_GAP - TOOLTIP_ARROW_HEIGHT, minX, maxX);
    top = clamp(anchorCenterY - tooltipHeight / 2, minY, maxY);
    arrowLeft = tooltipWidth - 1;
    arrowTop = clamp(
      anchorCenterY - top - TOOLTIP_ARROW_WIDTH / 2,
      TOOLTIP_CORNER_CLEARANCE,
      tooltipHeight - TOOLTIP_CORNER_CLEARANCE - TOOLTIP_ARROW_WIDTH,
    );
  } else {
    left = clamp(anchor.x + anchor.width + TOOLTIP_TRIGGER_GAP + TOOLTIP_ARROW_HEIGHT, minX, maxX);
    top = clamp(anchorCenterY - tooltipHeight / 2, minY, maxY);
    arrowLeft = -(TOOLTIP_ARROW_HEIGHT - 1);
    arrowTop = clamp(
      anchorCenterY - top - TOOLTIP_ARROW_WIDTH / 2,
      TOOLTIP_CORNER_CLEARANCE,
      tooltipHeight - TOOLTIP_CORNER_CLEARANCE - TOOLTIP_ARROW_WIDTH,
    );
  }

  const showArrow =
    placement === 'top'
      ? Math.abs(top + tooltipHeight - anchor.y) < 36
      : placement === 'bottom'
        ? Math.abs(top - (anchor.y + anchor.height)) < 36
        : true;

  return {
    placement,
    left,
    top,
    width: tooltipWidth,
    arrowLeft,
    arrowTop,
    showArrow,
  };
}
