import React from 'react';
import Svg, { Circle, Path, Rect, G } from 'react-native-svg';
import { Colors } from '@/constants/theme';
import type { IllustrationProps } from './MasonIllustration';

const OUTLINE = Colors.light.text;
const SKIN = '#F2C19E';
const TEAL = Colors.light.brand;
const ACCENT = Colors.light.accent;
const ACCENT_DARK = Colors.light.accentInk;

export function TileWorkerIllustration({ size = 64 }: IllustrationProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 128 128" fill="none">
      {/* Floor Tiles */}
      <G>
        <Rect x="64" y="96" width="24" height="14" rx="2" fill={Colors.light.brandBg} stroke={OUTLINE} strokeWidth={2.5} />
        <Rect x="90" y="96" width="24" height="14" rx="2" fill={Colors.light.surface} stroke={OUTLINE} strokeWidth={2.5} />
        <Rect x="78" y="82" width="24" height="14" rx="2" fill={Colors.light.accentBg} stroke={OUTLINE} strokeWidth={2.5} />
      </G>

      {/* Torso */}
      <Path
        d="M16 112 C16 82, 28 74, 44 74 C60 74, 70 82, 72 112 Z"
        fill={Colors.light.success}
        stroke={OUTLINE}
        strokeWidth={3}
        strokeLinejoin="round"
      />
      <Rect x="32" y="75" width="7" height="37" fill={TEAL} stroke={OUTLINE} strokeWidth={2.2} />
      <Rect x="50" y="75" width="7" height="37" fill={TEAL} stroke={OUTLINE} strokeWidth={2.2} />

      {/* Neck & Head */}
      <Rect x="37" y="62" width="14" height="14" rx="5" fill={SKIN} stroke={OUTLINE} strokeWidth={2.5} />
      <Circle cx="44" cy="46" r="18" fill={SKIN} stroke={OUTLINE} strokeWidth={3} />
      <Circle cx="39" cy="47" r="2.1" fill={OUTLINE} />
      <Circle cx="50" cy="47" r="2.1" fill={OUTLINE} />
      <Path d="M39 54 Q44 58 49 54" stroke={OUTLINE} strokeWidth={2.3} strokeLinecap="round" />

      {/* Helmet */}
      <Path d="M24 39 C24 22, 64 22, 64 39 Z" fill={ACCENT} stroke={OUTLINE} strokeWidth={3} />
      <Rect x="21" y="37" width="46" height="6" rx="3" fill={ACCENT_DARK} stroke={OUTLINE} strokeWidth={2.5} />

      {/* Arm & Notched Trowel */}
      <Path d="M60 88 L78 82 L82 88 L64 95 Z" fill={SKIN} stroke={OUTLINE} strokeWidth={2.5} strokeLinejoin="round" />
      <Rect x="78" y="78" width="18" height="8" rx="1.5" fill="#9FB3B8" stroke={OUTLINE} strokeWidth={2.2} />
      <Path d="M74 82 L80 82" stroke={ACCENT_DARK} strokeWidth={4} strokeLinecap="round" />
    </Svg>
  );
}
