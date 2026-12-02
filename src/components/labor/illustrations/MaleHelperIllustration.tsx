import React from 'react';
import Svg, { Circle, Path, Rect, G } from 'react-native-svg';
import { Colors } from '@/constants/theme';
import type { IllustrationProps } from './MasonIllustration';

const OUTLINE = Colors.light.text;
const SKIN = '#F2C19E';
const TEAL = Colors.light.brand;
const ACCENT = Colors.light.accent;
const ACCENT_DARK = Colors.light.accentInk;
const BRICK_A = '#C96A4B';
const BRICK_B = '#B45639';

export function MaleHelperIllustration({ size = 64 }: IllustrationProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 128 128" fill="none">
      {/* Torso */}
      <Path
        d="M22 112 C22 82, 34 74, 50 74 C66 74, 78 82, 78 112 Z"
        fill={Colors.light.success}
        stroke={OUTLINE}
        strokeWidth={3}
        strokeLinejoin="round"
      />
      <Rect x="36" y="75" width="7" height="37" fill={ACCENT} stroke={OUTLINE} strokeWidth={2.5} />
      <Rect x="57" y="75" width="7" height="37" fill={ACCENT} stroke={OUTLINE} strokeWidth={2.5} />

      {/* Neck & Head */}
      <Rect x="43" y="62" width="14" height="14" rx="5" fill={SKIN} stroke={OUTLINE} strokeWidth={2.5} />
      <Circle cx="50" cy="46" r="19" fill={SKIN} stroke={OUTLINE} strokeWidth={3} />
      <Circle cx="44" cy="47" r="2.2" fill={OUTLINE} />
      <Circle cx="56" cy="47" r="2.2" fill={OUTLINE} />
      <Path d="M44 55 Q50 59 56 55" stroke={OUTLINE} strokeWidth={2.5} strokeLinecap="round" />

      {/* Safety Helmet */}
      <Path d="M29 39 C29 22, 71 22, 71 39 Z" fill={ACCENT} stroke={OUTLINE} strokeWidth={3} strokeLinejoin="round" />
      <Rect x="25" y="37" width="50" height="6" rx="3" fill={ACCENT_DARK} stroke={OUTLINE} strokeWidth={2.5} />

      {/* Arms supporting brick tray */}
      <Path d="M68 88 L88 92 L88 100 L66 96 Z" fill={SKIN} stroke={OUTLINE} strokeWidth={2.5} strokeLinejoin="round" />

      {/* Tray & Stacked Bricks */}
      <G>
        <Path d="M68 90 L116 90 L110 98 L74 98 Z" fill={TEAL} stroke={OUTLINE} strokeWidth={2.5} strokeLinejoin="round" />
        <Rect x="72" y="78" width="19" height="12" rx="2" fill={BRICK_A} stroke={OUTLINE} strokeWidth={2.5} />
        <Rect x="91" y="78" width="19" height="12" rx="2" fill={BRICK_B} stroke={OUTLINE} strokeWidth={2.5} />
        <Rect x="81" y="66" width="19" height="12" rx="2" fill={BRICK_B} stroke={OUTLINE} strokeWidth={2.5} />
      </G>
    </Svg>
  );
}
