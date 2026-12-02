import React from 'react';
import Svg, { Circle, Path, Rect, G } from 'react-native-svg';
import { Colors } from '@/constants/theme';

export interface IllustrationProps {
  size?: number;
}

const OUTLINE = Colors.light.text;
const SKIN = '#F2C19E';
const TEAL = Colors.light.brand;
const ACCENT = Colors.light.accent;
const ACCENT_DARK = Colors.light.accentInk;
const BRICK_A = '#C96A4B';
const BRICK_B = '#B45639';

export function MasonIllustration({ size = 64 }: IllustrationProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 128 128" fill="none">
      {/* Torso & Overalls */}
      <Path
        d="M20 112 C20 82, 34 74, 52 74 C70 74, 80 82, 82 112 Z"
        fill={TEAL}
        stroke={OUTLINE}
        strokeWidth={3}
        strokeLinejoin="round"
      />
      <Rect x="36" y="75" width="8" height="37" fill={ACCENT} stroke={OUTLINE} strokeWidth={2.5} />
      <Rect x="58" y="75" width="8" height="37" fill={ACCENT} stroke={OUTLINE} strokeWidth={2.5} />

      {/* Neck & Head */}
      <Rect x="44" y="62" width="14" height="14" rx="5" fill={SKIN} stroke={OUTLINE} strokeWidth={2.5} />
      <Circle cx="51" cy="46" r="19" fill={SKIN} stroke={OUTLINE} strokeWidth={3} />
      <Circle cx="45" cy="47" r="2.2" fill={OUTLINE} />
      <Circle cx="57" cy="47" r="2.2" fill={OUTLINE} />
      <Path d="M45 55 Q51 59 57 55" stroke={OUTLINE} strokeWidth={2.5} strokeLinecap="round" />

      {/* Safety Helmet */}
      <Path d="M30 39 C30 22, 72 22, 72 39 Z" fill={ACCENT} stroke={OUTLINE} strokeWidth={3} strokeLinejoin="round" />
      <Rect x="26" y="37" width="50" height="6" rx="3" fill={ACCENT_DARK} stroke={OUTLINE} strokeWidth={2.5} />

      {/* Arm holding masonry trowel */}
      <Path d="M72 86 L92 78 L96 86 L74 96 Z" fill={SKIN} stroke={OUTLINE} strokeWidth={2.5} strokeLinejoin="round" />
      {/* Masonry Trowel */}
      <Path d="M92 80 L102 74 L112 80 L100 88 Z" fill="#9FB3B8" stroke={OUTLINE} strokeWidth={2.5} strokeLinejoin="round" />
      <Path d="M88 83 L94 79" stroke={ACCENT_DARK} strokeWidth={4} strokeLinecap="round" />

      {/* Brick Wall */}
      <G>
        <Rect x="64" y="100" width="24" height="12" rx="2" fill={BRICK_A} stroke={OUTLINE} strokeWidth={2.5} />
        <Rect x="88" y="100" width="24" height="12" rx="2" fill={BRICK_B} stroke={OUTLINE} strokeWidth={2.5} />
        <Rect x="74" y="88" width="24" height="12" rx="2" fill={BRICK_B} stroke={OUTLINE} strokeWidth={2.5} />
        <Rect x="98" y="88" width="20" height="12" rx="2" fill={BRICK_A} stroke={OUTLINE} strokeWidth={2.5} />
        <Rect x="84" y="76" width="24" height="12" rx="2" fill={BRICK_A} stroke={OUTLINE} strokeWidth={2.5} />
      </G>
    </Svg>
  );
}
