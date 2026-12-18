import React from 'react';
import { View } from 'react-native';
import Svg, { Polygon, Polyline } from 'react-native-svg';
import {
  TOOLTIP_ARROW_HEIGHT,
  TOOLTIP_ARROW_WIDTH,
  TooltipPlacement,
} from '@/components/help/tooltipPositioning';

export function TooltipPointer({
  placement,
  arrowLeft,
  arrowTop,
  fillColor,
  borderColor,
}: {
  placement: TooltipPlacement;
  arrowLeft: number;
  arrowTop: number;
  fillColor: string;
  borderColor: string;
}) {
  const isVertical = placement === 'top' || placement === 'bottom';
  const width = isVertical ? TOOLTIP_ARROW_WIDTH : TOOLTIP_ARROW_HEIGHT;
  const height = isVertical ? TOOLTIP_ARROW_HEIGHT : TOOLTIP_ARROW_WIDTH;

  let fillPoints = '';
  let strokePoints = '';

  if (placement === 'top') {
    fillPoints = `0,0 ${TOOLTIP_ARROW_WIDTH},0 ${TOOLTIP_ARROW_WIDTH / 2},${TOOLTIP_ARROW_HEIGHT}`;
    strokePoints = `0.5,0 ${TOOLTIP_ARROW_WIDTH / 2},${TOOLTIP_ARROW_HEIGHT - 0.5} ${TOOLTIP_ARROW_WIDTH - 0.5},0`;
  } else if (placement === 'bottom') {
    fillPoints = `0,${TOOLTIP_ARROW_HEIGHT} ${TOOLTIP_ARROW_WIDTH},${TOOLTIP_ARROW_HEIGHT} ${TOOLTIP_ARROW_WIDTH / 2},0`;
    strokePoints = `0.5,${TOOLTIP_ARROW_HEIGHT} ${TOOLTIP_ARROW_WIDTH / 2},0.5 ${TOOLTIP_ARROW_WIDTH - 0.5},${TOOLTIP_ARROW_HEIGHT}`;
  } else if (placement === 'left') {
    fillPoints = `0,0 ${TOOLTIP_ARROW_HEIGHT},${TOOLTIP_ARROW_WIDTH / 2} 0,${TOOLTIP_ARROW_WIDTH}`;
    strokePoints = `0,0.5 ${TOOLTIP_ARROW_HEIGHT - 0.5},${TOOLTIP_ARROW_WIDTH / 2} 0,${TOOLTIP_ARROW_WIDTH - 0.5}`;
  } else {
    fillPoints = `${TOOLTIP_ARROW_HEIGHT},0 0,${TOOLTIP_ARROW_WIDTH / 2} ${TOOLTIP_ARROW_HEIGHT},${TOOLTIP_ARROW_WIDTH}`;
    strokePoints = `${TOOLTIP_ARROW_HEIGHT},0.5 0.5,${TOOLTIP_ARROW_WIDTH / 2} ${TOOLTIP_ARROW_HEIGHT},${TOOLTIP_ARROW_WIDTH - 0.5}`;
  }

  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: arrowLeft,
        top: arrowTop,
        width,
        height,
        zIndex: 2,
      }}
    >
      <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        <Polygon points={fillPoints} fill={fillColor} />
        <Polyline
          points={strokePoints}
          fill="none"
          stroke={borderColor}
          strokeWidth={1}
          strokeLinejoin="round"
        />
      </Svg>
    </View>
  );
}
